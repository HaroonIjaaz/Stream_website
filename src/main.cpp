#define CPPHTTPLIB_THREAD_POOL_COUNT 12

#include <httplib.h>
#include <json.hpp>

#include "buffer/PacketBuffer.h"
#include "catalog/CatalogLoader.h"
#include "lookup/StreamLookup.h"
#include "playback/PlaybackManager.h"
#include "player/VideoPlayer.h"
#include "routing/SourceRouter.h"
#include "streaming/ChunkStream.h"

#include <algorithm>
#include <atomic>
#include <cctype>
#include <chrono>
#include <csignal>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <iostream>
#include <mutex>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#endif

using namespace std;
using json = nlohmann::json;

namespace {

constexpr const char* SERVER_URL = "http://127.0.0.1:8080";
constexpr int MAX_NODES = 4096;
constexpr int LOG_CAPACITY = 48;
// Every playing video holds a thread, so this is larger than the API needs.
constexpr int SERVER_THREADS = 32;
constexpr int STREAM_BLOCK = 64 * 1024;
constexpr int STREAM_POLL_MS = 500;
constexpr int STREAM_GIVE_UP_MS = 45000;

struct ConnectorNode {
    string id;
    string name;
    string url;
    string protocol;
    int latencyMs;
    bool online;
};

struct BackendState {
    mutex guard;
    CatalogLoader catalog;
    StreamLookup lookup;
    PacketBuffer buffer;
    SourceRouter router;
    PlaybackManager playback;
    string routedMediaId;
    ConnectorNode nodes[MAX_NODES];
    int nodeCount;
    vector<string> myList;
    string logs[LOG_CAPACITY];
    int logStart;
    int logCount;
    uint64_t packetSequence;
    uint64_t customSourceSequence;
    uint64_t userMediaSequence;

    BackendState()
        : lookup(5003), buffer(48), router(64), nodeCount(0), logStart(0),
          logCount(0), packetSequence(0), customSourceSequence(0),
          userMediaSequence(0) {}
};

BackendState state;
ChunkStream chunkStream;
atomic<bool> running(true);
atomic<bool> serverFailed(false);

void addLog(const string& message) {
    cout << "[StreamFlow] " << message << endl;
    size_t index = static_cast<size_t>((state.logStart + state.logCount) %
                                       LOG_CAPACITY);
    if (state.logCount == LOG_CAPACITY) {
        state.logs[state.logStart] = message;
        state.logStart = (state.logStart + 1) % LOG_CAPACITY;
    } else {
        state.logs[index] = message;
        ++state.logCount;
    }
}

bool isValidHttpUrl(const string& url) {
    return VideoPlayer::isSafeHttpUrl(url);
}

string toLowerCase(string value) {
    transform(value.begin(), value.end(), value.begin(),
              [](unsigned char ch) { return static_cast<char>(tolower(ch)); });
    return value;
}

string detectProtocol(const string& rawUrl) {
    string url = toLowerCase(rawUrl);
    size_t suffix = url.find_first_of("?#");
    if (suffix != string::npos) url.erase(suffix);
    const auto endsWith = [&url](const string& extension) {
        return url.size() >= extension.size() &&
               url.compare(url.size() - extension.size(), extension.size(),
                           extension) == 0;
    };
    if (endsWith(".m3u8")) return "HLS";
    if (endsWith(".mpd")) return "DASH";
    if (endsWith(".mp4") || endsWith(".m4v")) return "MP4";
    if (endsWith(".webm")) return "WebM";
    if (endsWith(".mp3") || endsWith(".m4a") || endsWith(".aac") ||
        endsWith(".ogg") || endsWith(".opus") || endsWith(".wav")) {
        return "Audio";
    }
    return "HTTP";
}

json sourceJson(const MirrorSource& source) {
    return json{{"id", source.id},
                {"name", source.name},
                {"url", source.url},
                {"protocol", source.protocol},
                {"latencyMs", source.latencyMs},
                {"online", source.online}};
}

json mediaJson(const MediaItem& item, bool includeSources = true) {
    json result = {{"id", item.id},
                   {"title", item.title},
                   {"subtitle", item.subtitle},
                   {"type", item.type},
                   {"category", item.category},
                   {"genre", item.genre},
                   {"year", item.year},
                   {"rating", item.rating},
                   {"duration", item.duration},
                   {"resolution", item.resolution},
                   {"posterUrl", item.posterUrl},
                   {"description", item.description},
                   {"seriesId", item.seriesId},
                   {"season", item.season},
                   {"episode", item.episode},
                   {"featured", item.featured},
                   {"sourceCount", item.sourceCount}};
    if (includeSources) {
        result["sources"] = json::array();
        for (int i = 0; i < item.sourceCount; ++i) {
            result["sources"].push_back(sourceJson(item.sources[i]));
        }
    }
    return result;
}

json episodeJson(const EpisodeEntry& episode) {
    return json{{"id", episode.mediaId},
                {"title", episode.title},
                {"seriesId", episode.seriesId},
                {"season", episode.season},
                {"episode", episode.episode}};
}

void sendJsonResponse(httplib::Response& response, const json& body, int status = 200) {
    response.status = status;
    response.set_content(body.dump(), "application/json; charset=utf-8");
    response.set_header("Cache-Control", "no-store");
}

void sendErrorResponse(httplib::Response& response, int status, const string& message) {
    sendJsonResponse(response, json{{"error", message}}, status);
}

bool parseJson(const httplib::Request& request, json& body,
               httplib::Response& response) {
    try {
        body = request.body.empty() ? json::object() : json::parse(request.body);
        if (!body.is_object()) {
            sendErrorResponse(response, 400, "JSON request body must be an object");
            return false;
        }
        return true;
    } catch (const json::exception&) {
        sendErrorResponse(response, 400, "Malformed JSON request body");
        return false;
    }
}

string getString(const json& body, const char* key,
                 const string& fallback = string()) {
    json::const_iterator value = body.find(key);
    return value != body.end() && value->is_string() ? value->get<string>()
                                                      : fallback;
}

int getInt(const json& body, const char* key, int fallback) {
    json::const_iterator value = body.find(key);
    if (value == body.end() || !value->is_number_integer()) return fallback;
    return value->get<int>();
}

int onlineLatency(const MediaItem& item) {
    int best = 100000;
    for (int i = 0; i < item.sourceCount; ++i) {
        if (item.sources[i].online && item.sources[i].latencyMs < best) {
            best = item.sources[i].latencyMs;
        }
    }
    return best == 100000 ? 100000 : best;
}

void ensureRouter(const string& mediaId) {
    if (state.routedMediaId == mediaId) return;
    MediaItem* item = state.lookup.findById(mediaId);
    if (item == NULL) return;
    state.router.load(item->sources, item->sourceCount);
    state.routedMediaId = mediaId;
}

json rankedSources() {
    MirrorSource sources[MAX_MEDIA_SOURCES];
    int count = state.router.sortedSnapshot(sources, MAX_MEDIA_SOURCES);
    json result = json::array();
    for (int i = 0; i < count; ++i) result.push_back(sourceJson(sources[i]));
    return result;
}

void addNodeFromSource(const MirrorSource& source) {
    for (int i = 0; i < state.nodeCount; ++i) {
        if (state.nodes[i].id == source.id) return;
    }
    if (state.nodeCount >= MAX_NODES) return;
    ConnectorNode& node = state.nodes[state.nodeCount++];
    node.id = source.id;
    node.name = source.name;
    node.url = source.url;
    node.protocol = source.protocol;
    node.latencyMs = source.latencyMs;
    node.online = source.online;
}

bool saveMyList() {
    ofstream output("data/mylist.txt", ios::trunc);
    for (size_t i = 0; i < state.myList.size(); ++i) {
        output << state.myList[i] << '\n';
    }
    return output.good();
}

bool saveHistory() {
    ofstream output("data/history.txt", ios::trunc);
    vector<HistoryEntry> entries(
        static_cast<size_t>(state.playback.historyCount()));
    int count = state.playback.historySnapshot(
        entries.data(), static_cast<int>(entries.size()));
    for (int i = 0; i < count; ++i) {
        output << entries[i].mediaId << '|' << entries[i].title << '|'
               << entries[i].progressSeconds << '\n';
    }
    return output.good();
}

json persistedUserMedia(const MediaItem& item) {
    json sources = json::array();
    for (int i = 0; i < item.sourceCount; ++i) {
        const MirrorSource& source = item.sources[i];
        sources.push_back(json{{"id", source.id},
                               {"name", source.name},
                               {"url", source.url},
                               {"protocol", source.protocol},
                               {"latencyMs", source.latencyMs}});
    }
    return json{{"id", item.id},
                {"title", item.title},
                {"type", item.type},
                {"genre", item.genre},
                {"year", item.year},
                {"resolution", item.resolution},
                {"posterUrl", item.posterUrl},
                {"description", item.description},
                {"seriesId", item.seriesId},
                {"season", item.season},
                {"episode", item.episode},
                {"sources", sources}};
}

bool writeUserCatalog(const json& items) {
    const string temporaryPath = "data/user_catalog.json.tmp";
    const string catalogPath = "data/user_catalog.json";
    ofstream output(temporaryPath.c_str(), ios::trunc);
    if (!output) return false;
    output << items.dump(2);
    output.close();
    if (!output.good()) return false;
#ifdef _WIN32
    return MoveFileExA(temporaryPath.c_str(), catalogPath.c_str(),
                       MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) != 0;
#else
    error_code result;
    filesystem::rename(temporaryPath, catalogPath, result);
    return !result;
#endif
}

bool saveUserCatalog(const MediaItem* extra = NULL,
                     const MediaItem* replacement = NULL) {
    json items = json::array();
    bool replacementWritten = false;
    bool extraWritten = false;
    for (int i = 0; i < state.catalog.size(); ++i) {
        const MediaItem* item = state.catalog.at(i);
        if (item->id.compare(0, 4, "USR-") == 0) {
            if (replacement != NULL && item->id == replacement->id) {
                items.push_back(persistedUserMedia(*replacement));
                replacementWritten = true;
            } else {
                items.push_back(persistedUserMedia(*item));
            }
            if (extra != NULL && item->id == extra->id) extraWritten = true;
        }
    }
    if (replacement != NULL && !replacementWritten) {
        items.push_back(persistedUserMedia(*replacement));
    }
    if (extra != NULL && !extraWritten) items.push_back(persistedUserMedia(*extra));

    return writeUserCatalog(items);
}

bool saveUserCatalogBatch(const vector<MediaItem>& extraItems) {
    json items = json::array();
    for (int i = 0; i < state.catalog.size(); ++i) {
        const MediaItem* item = state.catalog.at(i);
        if (item->id.compare(0, 4, "USR-") == 0) {
            items.push_back(persistedUserMedia(*item));
        }
    }
    for (size_t i = 0; i < extraItems.size(); ++i) {
        items.push_back(persistedUserMedia(extraItems[i]));
    }
    return writeUserCatalog(items);
}

bool loadUserCatalog() {
    const string catalogPath = "data/user_catalog.json";
    if (!filesystem::exists(catalogPath)) return true;
    ifstream input(catalogPath.c_str());
    if (!input) return false;

    json entries;
    try {
        input >> entries;
    } catch (const json::exception&) {
        addLog("User catalog is not valid JSON.");
        return false;
    }
    if (!entries.is_array()) return false;

    const string allowedTypes[] = {"movie", "series", "live", "sports", "music"};
    for (size_t i = 0; i < entries.size(); ++i) {
        const json& entry = entries[i];
        if (!entry.is_object()) return false;
        MediaItem item;
        item.id = getString(entry, "id");
        item.title = getString(entry, "title");
        item.type = toLowerCase(getString(entry, "type"));
        item.category = item.type;
        item.genre = getString(entry, "genre");
        item.year = getString(entry, "year");
        item.resolution = getString(entry, "resolution");
        item.posterUrl = getString(entry, "posterUrl");
        item.description = getString(entry, "description");
        item.seriesId = getString(entry, "seriesId");
        item.season = getInt(entry, "season", 0);
        item.episode = getInt(entry, "episode", 0);

        bool typeAllowed = false;
        for (size_t j = 0; j < sizeof(allowedTypes) / sizeof(allowedTypes[0]); ++j) {
            if (item.type == allowedTypes[j]) typeAllowed = true;
        }
        if (item.id.compare(0, 4, "USR-") != 0 || item.title.empty() ||
            !typeAllowed ||
            (!item.posterUrl.empty() && !isValidHttpUrl(item.posterUrl))) {
            return false;
        }
        const json sources = entry.value("sources", json::array());
        if (!sources.is_array() || sources.empty() ||
            sources.size() > MAX_MEDIA_SOURCES) {
            return false;
        }
        for (size_t j = 0; j < sources.size(); ++j) {
            if (!sources[j].is_object()) return false;
            MirrorSource& source = item.sources[item.sourceCount];
            source.id = getString(sources[j], "id");
            source.name = getString(sources[j], "name");
            source.url = getString(sources[j], "url");
            source.protocol = detectProtocol(source.url);
            source.latencyMs = max(0, getInt(sources[j], "latencyMs", 0));
            source.online = true;
            if (source.id.empty() || source.name.empty() ||
                !isValidHttpUrl(source.url)) {
                return false;
            }
            ++item.sourceCount;
        }
        if (state.catalog.addItem(item) == NULL) return false;
    }
    return true;
}

string trimCopy(const string& value) {
    size_t first = value.find_first_not_of(" \t\r\n");
    if (first == string::npos) return string();
    size_t last = value.find_last_not_of(" \t\r\n");
    return value.substr(first, last - first + 1);
}

void loadPersistence() {
    ifstream myListFile("data/mylist.txt");
    string line;
    while (getline(myListFile, line)) {
        if (state.lookup.findById(line) != NULL) {
            state.myList.push_back(line);
        }
    }

    ifstream historyFile("data/history.txt");
    vector<HistoryEntry> saved;
    while (getline(historyFile, line)) {
        HistoryEntry entry;
        stringstream parser(line);
        string progress;
        if (!getline(parser, entry.mediaId, '|') ||
            !getline(parser, entry.title, '|') ||
            !getline(parser, progress)) {
            continue;
        }
        try {
            entry.progressSeconds = stod(progress);
        } catch (...) {
            entry.progressSeconds = 0.0;
        }
        saved.push_back(entry);
    }
    for (size_t i = saved.size(); i > 0; --i) {
        state.playback.pushHistory(saved[i - 1]);
    }
}

// Rebuild the hash-table + trie index from scratch.
//
// Why this exists: the catalog is a dynamic array. When it grows, it
// moves to a bigger array and the old one is freed, so every MediaItem*
// stored in the lookup index would point into freed memory. After any
// batch of additions we therefore throw the index away and re-insert
// every item at its current address. Caller must hold state.guard.
void rebuildLookupIndex() {
    state.lookup.clear();
    for (int i = 0; i < state.catalog.size(); ++i) {
        state.lookup.insert(state.catalog.at(i));
    }
}

bool initializeBackend() {
    if (!state.catalog.load("data/catalog.txt")) {
        addLog("Catalog load failed: data/catalog.txt is missing or invalid.");
        return false;
    }
    if (!loadUserCatalog()) {
        addLog("Could not load data/user_catalog.json.");
        return false;
    }
    state.lookup.clear();
    for (int i = 0; i < state.catalog.size(); ++i) {
        MediaItem* item = state.catalog.at(i);
        item->featured = item->rating >= 8.7;
        state.lookup.insert(item);
        for (int j = 0; j < item->sourceCount; ++j) {
            addNodeFromSource(item->sources[j]);
        }
    }
    loadPersistence();
    addLog("Loaded " + to_string(state.catalog.size()) +
           " catalog entries into the custom hash table and trie.");
    return true;
}

vector<EpisodeEntry> collectEpisodes(const string& seriesId) {
    vector<EpisodeEntry> episodes;
    for (int i = 0; i < state.catalog.size(); ++i) {
        const MediaItem* item = state.catalog.at(i);
        if (item->type == "series" && item->seriesId == seriesId) {
            EpisodeEntry episode;
            episode.mediaId = item->id;
            episode.title = item->title;
            episode.seriesId = item->seriesId;
            episode.season = item->season;
            episode.episode = item->episode;
            episodes.push_back(episode);
        }
    }
    sort(episodes.begin(), episodes.end(),
         [](const EpisodeEntry& left, const EpisodeEntry& right) {
             return left.season == right.season
                        ? left.episode < right.episode
                        : left.season < right.season;
         });
    return episodes;
}

json nodeJson(const ConnectorNode& node) {
    return json{{"id", node.id},
                {"name", node.name},
                {"url", node.url},
                {"protocol", node.protocol},
                {"latencyMs", node.latencyMs},
                {"online", node.online}};
}

json bufferJson() {
    return json{{"fillPercentage", state.buffer.fillPercentage()},
                {"front", state.buffer.frontIndex()},
                {"rear", state.buffer.rearIndex()},
                {"count", state.buffer.count()},
                {"capacity", state.buffer.capacity()}};
}

json recentLogs(int maxItems) {
    json output = json::array();
    int start = state.logCount > maxItems
                    ? (state.logStart + state.logCount - maxItems) % LOG_CAPACITY
                    : state.logStart;
    int count = min(state.logCount, maxItems);
    for (int i = 0; i < count; ++i) {
        output.push_back(state.logs[(start + i) % LOG_CAPACITY]);
    }
    return output;
}

string decodePath(const string& path) {
    string decoded;
    for (size_t i = 0; i < path.size(); ++i) {
        if (path[i] == '%' && i + 2 < path.size()) {
            char hex[3] = {path[i + 1], path[i + 2], '\0'};
            char* end = NULL;
            long value = strtol(hex, &end, 16);
            if (end != hex && *end == '\0') {
                decoded.push_back(static_cast<char>(value));
                i += 2;
                continue;
            }
        }
        decoded.push_back(path[i]);
    }
    return decoded;
}

filesystem::path workingDirectoryPath() {
#ifdef _WIN32
    DWORD required = GetCurrentDirectoryA(0, NULL);
    if (required == 0) return filesystem::current_path();
    vector<char> buffer(required);
    DWORD written = GetCurrentDirectoryA(required, &buffer[0]);
    if (written == 0 || written >= required) return filesystem::current_path();
    string value(&buffer[0], written);
    const string extendedPrefix = "\\\\?\\";
    if (value.compare(0, extendedPrefix.size(), extendedPrefix) == 0) {
        value.erase(0, extendedPrefix.size());
    }
    return filesystem::path(value);
#else
    return filesystem::current_path();
#endif
}

string contentType(const string& path) {
    string extension = toLowerCase(filesystem::path(path).extension().string());
    if (extension == ".html") return "text/html; charset=utf-8";
    if (extension == ".css") return "text/css; charset=utf-8";
    if (extension == ".js") return "application/javascript; charset=utf-8";
    if (extension == ".svg") return "image/svg+xml";
    if (extension == ".json") return "application/json; charset=utf-8";
    if (extension == ".txt") return "text/plain; charset=utf-8";
    if (extension == ".ico") return "image/x-icon";
    if (extension == ".png") return "image/png";
    if (extension == ".jpg" || extension == ".jpeg") return "image/jpeg";
    if (extension == ".webp") return "image/webp";
    return "application/octet-stream";
}

bool serveStatic(const httplib::Request& request, httplib::Response& response) {
    string requested = decodePath(request.path);
    if (requested.find("..") != string::npos ||
        requested.find('\\') != string::npos ||
        requested.find('\0') != string::npos ||
        requested.find(':') != string::npos) {
        sendErrorResponse(response, 403, "Path traversal is not allowed");
        return true;
    }
    if (requested.empty() || requested == "/") requested = "/index.html";
    while (!requested.empty() && requested[0] == '/') requested.erase(0, 1);
    filesystem::path relative(requested);
    if (relative.is_absolute() || relative.has_root_name()) {
        sendErrorResponse(response, 403, "Absolute paths are not allowed");
        return true;
    }

    try {
        filesystem::path root = filesystem::weakly_canonical(
            workingDirectoryPath() / "web");
        filesystem::path file = filesystem::weakly_canonical(root / relative);
        filesystem::path confined = filesystem::relative(file, root);
        if (confined.empty() || confined.is_absolute() ||
            *confined.begin() == filesystem::path("..") ||
            !filesystem::is_regular_file(file)) {
            sendErrorResponse(response, 404, "Static file not found");
            return true;
        }
        ifstream input(file, ios::binary);
        if (!input) {
            sendErrorResponse(response, 404, "Static file not found");
            return true;
        }
        string body((istreambuf_iterator<char>(input)),
                    istreambuf_iterator<char>());
        response.set_content(body, contentType(file.string()));
        response.set_header("X-Content-Type-Options", "nosniff");
        return true;
    } catch (const filesystem::filesystem_error&) {
        sendErrorResponse(response, 404, "Static file not found");
        return true;
    }
}

bool buildUserMedia(const json& body, MediaItem& item, string& failure) {
    item.title = trimCopy(getString(body, "title"));
    item.type = toLowerCase(trimCopy(getString(body, "type", "movie")));
    item.category = item.type;
    item.genre = trimCopy(getString(body, "genre"));
    item.year = trimCopy(getString(body, "year"));
    item.resolution = trimCopy(getString(body, "resolution"));
    item.posterUrl = trimCopy(getString(body, "posterUrl"));
    item.description = trimCopy(getString(body, "description"));
    item.seriesId = trimCopy(getString(body, "seriesId"));

    const string allowedTypes[] = {"movie", "series", "live", "sports", "music"};
    bool typeAllowed = false;
    for (size_t i = 0; i < sizeof(allowedTypes) / sizeof(allowedTypes[0]); ++i) {
        if (item.type == allowedTypes[i]) typeAllowed = true;
    }
    if (item.title.empty() || item.title.size() > 160 ||
        item.genre.size() > 80 || item.year.size() > 20 ||
        item.resolution.size() > 32 || item.description.size() > 4000) {
        failure = "Title is required; metadata exceeds its length limit";
        return false;
    }
    if (!typeAllowed) {
        failure = "Unsupported media type";
        return false;
    }

    const string url = trimCopy(getString(body, "url"));
    if (!isValidHttpUrl(url)) {
        failure = "A direct http:// or https:// media URL is required";
        return false;
    }
    if (!item.posterUrl.empty() && !isValidHttpUrl(item.posterUrl)) {
        failure = "Poster URL must use http:// or https://";
        return false;
    }

    if (item.type == "series") {
        int64_t season = 0;
        int64_t episode = 0;
        try {
            if (body.contains("season")) {
                if (!body["season"].is_number_integer()) {
                    failure = "season must be an integer";
                    return false;
                }
                season = body["season"].get<int64_t>();
            }
            if (body.contains("episode")) {
                if (!body["episode"].is_number_integer()) {
                    failure = "episode must be an integer";
                    return false;
                }
                episode = body["episode"].get<int64_t>();
            }
        } catch (const json::exception&) {
            failure = "season and episode must be integers";
            return false;
        }
        if (season < 0 || season > 999 || episode < 0 || episode > 999) {
            failure = "season and episode must be between 0 and 999";
            return false;
        }
        item.season = static_cast<int>(season);
        item.episode = static_cast<int>(episode);
    } else {
        item.seriesId.clear();
    }

    MirrorSource& source = item.sources[0];
    source.name = "User supplied source";
    source.url = url;
    source.protocol = detectProtocol(url);
    source.latencyMs = 0;
    source.online = true;
    item.sourceCount = 1;
    return true;
}

void installRoutes(httplib::Server& server) {
    server.Post("/api/v1/catalog",
                [](const httplib::Request& request,
                   httplib::Response& response) {
                    json body;
                    if (!parseJson(request, body, response)) return;
                    MediaItem item;
                    string failure;
                    if (!buildUserMedia(body, item, failure)) {
                        return sendErrorResponse(response, 400, failure);
                    }

                    lock_guard<mutex> lock(state.guard);
                    do {
                        item.id = "USR-" + to_string(++state.userMediaSequence);
                    } while (state.lookup.findById(item.id) != NULL);

                    MirrorSource& source = item.sources[0];
                    source.id = item.id + "-SOURCE-1";

                    if (!saveUserCatalog(&item)) {
                        return sendErrorResponse(response, 500,
                                     "Could not persist the new library item");
                    }
                    MediaItem* stored = state.catalog.addItem(item);
                    if (stored == NULL) {
                        if (!saveUserCatalog()) {
                            addLog("Could not roll back failed user catalog write.");
                        }
                        return sendErrorResponse(response, 409,
                                     "Could not add the library item");
                    }
                    // addItem may have moved the catalog array, which
                    // invalidates old index pointers: rebuild the index.
                    rebuildLookupIndex();
                    addNodeFromSource(source);
                    addLog("Added user stream " + item.title + ".");
                    sendJsonResponse(response, mediaJson(*stored), 201);
                });

    server.Post("/api/v1/catalog/import",
                [](const httplib::Request& request,
                   httplib::Response& response) {
                    json body;
                    if (!parseJson(request, body, response)) return;
                    if (!body.contains("items") || !body["items"].is_array() ||
                        body["items"].empty()) {
                        return sendErrorResponse(response, 400,
                                     "items must be a non-empty array of media entries");
                    }

                    vector<MediaItem> imported;
                    imported.reserve(body["items"].size());
                    for (size_t i = 0; i < body["items"].size(); ++i) {
                        if (!body["items"][i].is_object()) {
                            return sendErrorResponse(response, 400,
                                         "Imported entry " + to_string(i + 1) +
                                             " must be an object");
                        }
                        MediaItem item;
                        string failure;
                        if (!buildUserMedia(body["items"][i], item, failure)) {
                            return sendErrorResponse(response, 400,
                                         "Imported entry " + to_string(i + 1) +
                                             ": " + failure);
                        }
                        imported.push_back(item);
                    }

                    lock_guard<mutex> lock(state.guard);
                    vector<MediaItem> uniqueItems;
                    uniqueItems.reserve(imported.size());
                    size_t duplicateCount = 0;
                    vector<string> existingUrls;
                    for (int i = 0; i < state.catalog.size(); ++i) {
                        const MediaItem* current = state.catalog.at(i);
                        for (int j = 0; j < current->sourceCount; ++j) {
                            existingUrls.push_back(current->sources[j].url);
                        }
                    }
                    sort(existingUrls.begin(), existingUrls.end());
                    vector<pair<string, size_t> > incomingUrls;
                    incomingUrls.reserve(imported.size());
                    for (size_t i = 0; i < imported.size(); ++i) {
                        incomingUrls.push_back(
                            make_pair(imported[i].sources[0].url, i));
                    }
                    sort(incomingUrls.begin(), incomingUrls.end(),
                         [](const pair<string, size_t>& left,
                            const pair<string, size_t>& right) {
                             return left.first == right.first
                                        ? left.second < right.second
                                        : left.first < right.first;
                         });
                    vector<unsigned char> keep(imported.size(), 0);
                    string previousUrl;
                    bool hasPreviousUrl = false;
                    for (size_t i = 0; i < incomingUrls.size(); ++i) {
                        const string& url = incomingUrls[i].first;
                        const bool duplicateInBatch =
                            hasPreviousUrl && previousUrl == url;
                        const bool duplicateInCatalog =
                            binary_search(existingUrls.begin(),
                                          existingUrls.end(), url);
                        if (duplicateInBatch || duplicateInCatalog) {
                            ++duplicateCount;
                        } else {
                            keep[incomingUrls[i].second] = 1;
                        }
                        previousUrl = url;
                        hasPreviousUrl = true;
                    }
                    for (size_t i = 0; i < imported.size(); ++i) {
                        if (keep[i]) uniqueItems.push_back(imported[i]);
                    }
                    if (uniqueItems.empty()) {
                        return sendJsonResponse(response,
                                       json{{"imported", 0},
                                            {"duplicates", duplicateCount},
                                            {"items", json::array()}});
                    }
                    uint64_t nextSequence = state.userMediaSequence;
                    for (size_t i = 0; i < uniqueItems.size(); ++i) {
                        bool conflict = false;
                        do {
                            uniqueItems[i].id = "USR-" + to_string(++nextSequence);
                            conflict = state.lookup.findById(uniqueItems[i].id) != NULL;
                            for (size_t j = 0; !conflict && j < i; ++j) {
                                conflict = uniqueItems[j].id == uniqueItems[i].id;
                            }
                        } while (conflict);
                        uniqueItems[i].sources[0].id =
                            uniqueItems[i].id + "-SOURCE-1";
                    }
                    if (!saveUserCatalogBatch(uniqueItems)) {
                        return sendErrorResponse(response, 500,
                                     "Could not persist imported library entries");
                    }
                    json added = json::array();
                    for (size_t i = 0; i < uniqueItems.size(); ++i) {
                        MediaItem* stored = state.catalog.addItem(uniqueItems[i]);
                        if (stored == NULL) {
                            addLog("Catalog capacity changed during provider import.");
                            if (!saveUserCatalog()) {
                                addLog("Could not roll back failed provider import.");
                            }
                            return sendErrorResponse(response, 500,
                                         "Import was persisted but could not be indexed");
                        }
                        addNodeFromSource(stored->sources[0]);
                        added.push_back(mediaJson(*stored));
                    }
                    // The catalog array moved several times while
                    // doubling during this import, so rebuild the
                    // hash-table + trie index at the final addresses.
                    rebuildLookupIndex();
                    state.userMediaSequence = nextSequence;
                    addLog("Imported " + to_string(uniqueItems.size()) +
                           " user-provided media entries.");
                    sendJsonResponse(response,
                            json{{"imported", uniqueItems.size()},
                                 {"duplicates", duplicateCount},
                                 {"items", added}},
                            201);
                });

    server.Get("/api/v1/catalog", [](const httplib::Request& request,
                                     httplib::Response& response) {
        lock_guard<mutex> lock(state.guard);
        string type = request.has_param("type")
                          ? toLowerCase(request.get_param_value("type"))
                          : string();
        string genre = request.has_param("genre")
                           ? toLowerCase(request.get_param_value("genre"))
                           : string();
        string protocol = request.has_param("protocol")
                              ? toLowerCase(request.get_param_value("protocol"))
                              : string();
        string sortBy = request.has_param("sort")
                            ? toLowerCase(request.get_param_value("sort"))
                            : "trending";
        vector<MediaItem*> matches;
        for (int i = 0; i < state.catalog.size(); ++i) {
            MediaItem* item = state.catalog.at(i);
            MediaItem* indexed = state.lookup.findById(item->id);
            if (indexed == NULL) continue;
            if (!type.empty() && toLowerCase(item->type) != type) continue;
            if (!genre.empty() &&
                toLowerCase(item->genre).find(genre) == string::npos) continue;
            if (!protocol.empty()) {
                bool hasProtocol = false;
                for (int j = 0; j < item->sourceCount; ++j) {
                    if (toLowerCase(item->sources[j].protocol) == protocol) {
                        hasProtocol = true;
                        break;
                    }
                }
                if (!hasProtocol) continue;
            }
            matches.push_back(indexed);
        }
        // stable_sort keeps the catalog file order for equal ratings.
        stable_sort(matches.begin(), matches.end(),
             [&sortBy](const MediaItem* left, const MediaItem* right) {
                 if (sortBy == "latency") {
                     return onlineLatency(*left) < onlineLatency(*right);
                 }
                 if (sortBy == "sources") {
                     return left->sourceCount > right->sourceCount;
                 }
                 return left->rating > right->rating;
             });
        json items = json::array();
        for (size_t i = 0; i < matches.size(); ++i) {
            items.push_back(mediaJson(*matches[i]));
        }
        sendJsonResponse(response, json{{"items", items}, {"total", matches.size()}});
    });

    server.Get("/api/v1/catalog/trending",
               [](const httplib::Request&, httplib::Response& response) {
                   lock_guard<mutex> lock(state.guard);
                   vector<MediaItem*> ranked;
                   for (int i = 0; i < state.catalog.size(); ++i) {
                       MediaItem* item = state.catalog.at(i);
                       if (item->featured) ranked.push_back(item);
                   }
                   sort(ranked.begin(), ranked.end(),
                        [](const MediaItem* left, const MediaItem* right) {
                            return left->rating > right->rating;
                        });
                   json items = json::array();
                   for (size_t i = 0; i < ranked.size(); ++i) {
                       items.push_back(mediaJson(*ranked[i]));
                   }
                   sendJsonResponse(response,
                           json{{"featured", !ranked.empty() ? mediaJson(*ranked[0])
                                                     : json(nullptr)},
                                {"items", items}});
               });

    server.Get("/api/v1/search", [](const httplib::Request& request,
                                    httplib::Response& response) {
        lock_guard<mutex> lock(state.guard);
        string query = request.has_param("q") ? request.get_param_value("q")
                                               : string();
        vector<MediaItem*> found;
        if (!query.empty()) state.lookup.searchPrefix(query, found);
        json items = json::array();
        for (size_t i = 0; i < found.size(); ++i) {
            items.push_back(mediaJson(*found[i]));
        }
        sendJsonResponse(response, json{{"items", items}, {"query", query}});
    });

    server.Get(R"(/api/v1/media/([^/]+))",
               [](const httplib::Request& request,
                  httplib::Response& response) {
                   lock_guard<mutex> lock(state.guard);
                   string id = request.matches[1].str();
                   MediaItem* item = state.lookup.findById(id);
                   if (item == NULL) return sendErrorResponse(response, 404, "Media not found");
                   json result = mediaJson(*item);
                   if (!item->seriesId.empty()) {
                       vector<EpisodeEntry> episodes =
                           collectEpisodes(item->seriesId);
                       result["episodes"] = json::array();
                       for (size_t i = 0; i < episodes.size(); ++i) {
                           result["episodes"].push_back(episodeJson(episodes[i]));
                       }
                   }
                   sendJsonResponse(response, result);
               });

    server.Get(R"(/api/v1/stream/([^/]+)/sources)",
               [](const httplib::Request& request,
                  httplib::Response& response) {
                   lock_guard<mutex> lock(state.guard);
                   string id = request.matches[1].str();
                   if (state.lookup.findById(id) == NULL) {
                       return sendErrorResponse(response, 404, "Media not found");
                   }
                   ensureRouter(id);
                   sendJsonResponse(response,
                           json{{"mediaId", id}, {"sources", rankedSources()}});
               });

    server.Post(R"(/api/v1/stream/([^/]+)/failover)",
                [](const httplib::Request& request,
                   httplib::Response& response) {
                    lock_guard<mutex> lock(state.guard);
                    string id = request.matches[1].str();
                    MediaItem* item = state.lookup.findById(id);
                    if (item == NULL) return sendErrorResponse(response, 404, "Media not found");
                    ensureRouter(id);
                    MirrorSource failed;
                    MirrorSource next;
                    state.router.currentSource(failed);
                    // The viewer may have picked a source other than the root.
                    json body = json::parse(request.body, nullptr, false);
                    string playingId = body.is_object() ? getString(body, "sourceId") : "";
                    bool promoted = false;
                    MirrorSource* playing = NULL;
                    for (int i = 0; i < item->sourceCount; ++i) {
                        if (item->sources[i].id == playingId) playing = &item->sources[i];
                    }
                    if (playing != NULL && playing->id != failed.id) {
                        failed = *playing;
                        playing->online = false;
                        state.router.load(item->sources, item->sourceCount);
                        promoted = state.router.currentSource(next);
                    } else {
                        promoted = state.router.markCurrentSourceFailed(next);
                    }
                    if (failed.id.size() > 0) {
                        for (int i = 0; i < item->sourceCount; ++i) {
                            if (item->sources[i].id == failed.id) {
                                item->sources[i].online = false;
                                break;
                            }
                        }
                        addLog("Source failover for " + item->title + ": " +
                               failed.name + " failed.");
                    }
                    if (promoted) {
                        addLog("Promoted " + next.name + " (" +
                               to_string(next.latencyMs) + " ms).");
                    }
                    sendJsonResponse(response,
                            json{{"mediaId", id},
                                 {"exhausted", !promoted},
                                 {"failed", failed.id.empty()
                                                ? json(nullptr)
                                                : sourceJson(failed)},
                                 {"source", promoted ? sourceJson(next)
                                                     : json(nullptr)},
                                 {"sources", rankedSources()}});
                });

    server.Post(R"(/api/v1/stream/([^/]+)/mount)",
                [](const httplib::Request& request,
                   httplib::Response& response) {
                    json body;
                    if (!parseJson(request, body, response)) return;
                    string url = getString(body, "url");
                    if (!isValidHttpUrl(url)) {
                        return sendErrorResponse(response, 400,
                                     "Only safe http:// and https:// URLs are allowed");
                    }
                    lock_guard<mutex> lock(state.guard);
                    string id = request.matches[1].str();
                    MediaItem* item = state.lookup.findById(id);
                    if (item == NULL) return sendErrorResponse(response, 404, "Media not found");
                    MirrorSource source;
                    if (item->sourceCount >= MAX_MEDIA_SOURCES) {
                        return sendErrorResponse(response, 409, "Media source limit reached");
                    }
                    source.id = "CUSTOM-" + id + "-" +
                                to_string(item->sourceCount + 1);
                    source.name = getString(body, "name", "Custom mounted source");
                    source.url = url;
                    source.protocol = detectProtocol(url);
                    source.latencyMs = 0;
                    source.online = true;
                    ensureRouter(id);
                    MediaItem updated = *item;
                    updated.sources[updated.sourceCount++] = source;
                    const bool userItem = id.compare(0, 4, "USR-") == 0;
                    if (userItem && !saveUserCatalog(NULL, &updated)) {
                        return sendErrorResponse(response, 500,
                                     "Could not persist the mounted source");
                    }
                    if (!state.catalog.addSource(id, source)) {
                        if (userItem) saveUserCatalog(NULL, item);
                        return sendErrorResponse(response, 409, "Media source limit reached");
                    }
                    if (!state.router.addSource(source)) {
                        --item->sourceCount;
                        if (userItem && !saveUserCatalog(NULL, item)) {
                            addLog("Could not roll back failed mounted source write.");
                        }
                        return sendErrorResponse(response, 409, "Router source limit reached");
                    }
                    addNodeFromSource(source);
                    addLog("Mounted a custom source for " + item->title + ".");
                    sendJsonResponse(response,
                            json{{"source", sourceJson(source)},
                                 {"sources", rankedSources()}},
                            201);
                });


    // Remove one mirror/source from a title. The last remaining source
    // cannot be removed this way; delete the whole title instead.
    server.Delete(R"(/api/v1/stream/([^/]+)/sources/([^/]+))",
                  [](const httplib::Request& request,
                     httplib::Response& response) {
                      lock_guard<mutex> lock(state.guard);
                      string id = request.matches[1].str();
                      string sourceId = request.matches[2].str();
                      MediaItem* item = state.lookup.findById(id);
                      if (item == NULL) {
                          return sendErrorResponse(response, 404, "Media not found");
                      }
                      int sourceIndex = -1;
                      for (int i = 0; i < item->sourceCount; ++i) {
                          if (item->sources[i].id == sourceId) sourceIndex = i;
                      }
                      if (sourceIndex < 0) {
                          return sendErrorResponse(response, 404, "Source not found");
                      }
                      if (item->sourceCount <= 1) {
                          return sendErrorResponse(
                              response, 409,
                              "This is the only source. Remove the whole title instead.");
                      }
                      MediaItem updated = *item;
                      for (int i = sourceIndex; i + 1 < updated.sourceCount; ++i) {
                          updated.sources[i] = updated.sources[i + 1];
                      }
                      --updated.sourceCount;
                      const bool userItem = id.compare(0, 4, "USR-") == 0;
                      if (userItem && !saveUserCatalog(NULL, &updated)) {
                          return sendErrorResponse(
                              response, 500, "Could not persist the source removal");
                      }
                      *item = updated;
                      if (state.routedMediaId == id) state.routedMediaId.clear();
                      ensureRouter(id);
                      addLog("Removed a source from " + item->title + ".");
                      sendJsonResponse(response,
                                       json{{"mediaId", id},
                                            {"removedSourceId", sourceId},
                                            {"sources", rankedSources()}});
                  });

    // Remove a user-imported title from the library completely.
    server.Delete(R"(/api/v1/media/([^/]+))",
                  [](const httplib::Request& request,
                     httplib::Response& response) {
                      lock_guard<mutex> lock(state.guard);
                      string id = request.matches[1].str();
                      if (id.compare(0, 4, "USR-") != 0) {
                          return sendErrorResponse(
                              response, 403,
                              "Built-in catalog titles cannot be removed. "
                              "You can still remove individual sources.");
                      }
                      int index = -1;
                      string title;
                      for (int i = 0; i < state.catalog.size(); ++i) {
                          if (state.catalog.at(i)->id == id) {
                              index = i;
                              title = state.catalog.at(i)->title;
                              break;
                          }
                      }
                      if (index < 0) {
                          return sendErrorResponse(response, 404, "Media not found");
                      }
                      state.catalog.removeAt(index);
                      // Items after the gap moved: rebuild the index.
                      rebuildLookupIndex();
                      state.myList.erase(
                          remove(state.myList.begin(), state.myList.end(), id),
                          state.myList.end());
                      saveMyList();
                      if (state.routedMediaId == id) state.routedMediaId.clear();
                      if (!saveUserCatalog()) {
                          addLog("Could not persist removal of " + title + ".");
                      }
                      addLog("Removed " + title + " from the library.");
                      sendJsonResponse(response,
                                       json{{"removed", id}, {"title", title}});
                  });

    // Remove every user-imported title at once (e.g. a huge provider
    // import that does not play in your region). Built-in catalog
    // titles are kept.
    server.Delete("/api/v1/catalog/user",
                  [](const httplib::Request&,
                     httplib::Response& response) {
                      lock_guard<mutex> lock(state.guard);
                      int removed = 0;
                      for (int i = state.catalog.size() - 1; i >= 0; --i) {
                          if (state.catalog.at(i)->id.compare(0, 4, "USR-") == 0) {
                              state.catalog.removeAt(i);
                              ++removed;
                          }
                      }
                      rebuildLookupIndex();
                      vector<string> keptMyList;
                      for (size_t i = 0; i < state.myList.size(); ++i) {
                          if (state.myList[i].compare(0, 4, "USR-") != 0) {
                              keptMyList.push_back(state.myList[i]);
                          }
                      }
                      state.myList = keptMyList;
                      saveMyList();
                      state.routedMediaId.clear();
                      if (!saveUserCatalog()) {
                          return sendErrorResponse(
                              response, 500, "Could not persist the cleanup");
                      }
                      addLog("Removed " + to_string(removed) +
                             " imported library entries.");
                      sendJsonResponse(response, json{{"removed", removed}});
                  });

    server.Post("/api/v1/buffer/tick",
                [](const httplib::Request& request,
                   httplib::Response& response) {
                    json body;
                    if (!parseJson(request, body, response)) return;
                    lock_guard<mutex> lock(state.guard);
                    MediaPacket packet;
                    packet.sequence = ++state.packetSequence;
                    packet.bytes = static_cast<size_t>(
                        min(8 * 1024 * 1024, max(0, getInt(body, "bytes", 65536))));
                    packet.timestamp = chrono::duration<double>(
                                           chrono::steady_clock::now()
                                               .time_since_epoch())
                                           .count();
                    if (!state.buffer.enqueue(packet)) {
                        MediaPacket discarded;
                        state.buffer.dequeue(discarded);
                        state.buffer.enqueue(packet);
                    }
                    if (state.buffer.count() > 24) {
                        MediaPacket played;
                        state.buffer.dequeue(played);
                    }
                    sendJsonResponse(response, bufferJson());
                });

    server.Get("/api/v1/buffer/status",
               [](const httplib::Request&, httplib::Response& response) {
                   lock_guard<mutex> lock(state.guard);
                   sendJsonResponse(response, bufferJson());
               });

    server.Get(R"(/api/v1/playback/series/([^/]+))",
               [](const httplib::Request& request,
                  httplib::Response& response) {
                   lock_guard<mutex> lock(state.guard);
                   string id = request.matches[1].str();
                   MediaItem* item = state.lookup.findById(id);
                   if (item == NULL) return sendErrorResponse(response, 404, "Media not found");
                   string seriesId = item->seriesId.empty() ? item->id
                                                            : item->seriesId;
                   vector<EpisodeEntry> episodes = collectEpisodes(seriesId);
                   state.playback.setEpisodes(episodes.data(),
                                              static_cast<int>(episodes.size()));
                   json result = json::array();
                   for (size_t i = 0; i < episodes.size(); ++i) {
                       result.push_back(episodeJson(episodes[i]));
                   }
                   sendJsonResponse(response,
                           json{{"seriesId", seriesId},
                                {"episodes", result},
                                {"current", episodes.empty()
                                                ? json(nullptr)
                                                : episodeJson(episodes[0])}});
               });

    server.Post("/api/v1/playback/step",
                [](const httplib::Request& request,
                   httplib::Response& response) {
                    json body;
                    if (!parseJson(request, body, response)) return;
                    string direction = getString(body, "direction");
                    if (direction != "prev" && direction != "next") {
                        return sendErrorResponse(response, 400,
                                     "direction must be prev or next");
                    }
                    lock_guard<mutex> lock(state.guard);
                    EpisodeEntry episode;
                    if (!state.playback.step(direction == "next", episode)) {
                        return sendErrorResponse(response, 409, "No episode in that direction");
                    }
                    MediaItem* item = state.lookup.findById(episode.mediaId);
                    sendJsonResponse(response,
                            json{{"episode", episodeJson(episode)},
                                 {"media", item == NULL ? json(nullptr)
                                                        : mediaJson(*item)}});
                });

    server.Get("/api/v1/history",
               [](const httplib::Request&, httplib::Response& response) {
                   lock_guard<mutex> lock(state.guard);
                   vector<HistoryEntry> entries(
                       static_cast<size_t>(state.playback.historyCount()));
                   int count = state.playback.historySnapshot(
                       entries.data(), static_cast<int>(entries.size()));
                   json result = json::array();
                   for (int i = 0; i < count; ++i) {
                       result.push_back(
                           json{{"id", entries[i].mediaId},
                                {"title", entries[i].title},
                                {"progressSeconds", entries[i].progressSeconds}});
                   }
                   sendJsonResponse(response, json{{"items", result}});
               });

    server.Post("/api/v1/history/push",
                [](const httplib::Request& request,
                   httplib::Response& response) {
                    json body;
                    if (!parseJson(request, body, response)) return;
                    lock_guard<mutex> lock(state.guard);
                    string id = getString(body, "id");
                    MediaItem* item = state.lookup.findById(id);
                    if (item == NULL) return sendErrorResponse(response, 404, "Media not found");
                    HistoryEntry entry;
                    entry.mediaId = id;
                    entry.title = item->title;
                    json progress = body.value("progressSeconds", 0.0);
                    entry.progressSeconds = progress.is_number()
                                                 ? max(0.0, progress.get<double>())
                                                 : 0.0;
                    state.playback.pushHistory(entry);
                    if (!saveHistory()) {
                        return sendErrorResponse(response, 500, "Could not persist watch history");
                    }
                    sendJsonResponse(response,
                            json{{"item", json{{"id", id},
                                              {"title", item->title},
                                              {"progressSeconds",
                                               entry.progressSeconds}}},
                                 {"count", state.playback.historyCount()}},
                            201);
                });

    server.Post("/api/v1/history/pop",
                [](const httplib::Request&, httplib::Response& response) {
                    lock_guard<mutex> lock(state.guard);
                    HistoryEntry entry;
                    if (!state.playback.popHistory(entry)) {
                        return sendErrorResponse(response, 404, "History is empty");
                    }
                    if (!saveHistory()) {
                        return sendErrorResponse(response, 500, "Could not persist watch history");
                    }
                    sendJsonResponse(response,
                            json{{"id", entry.mediaId},
                                 {"title", entry.title},
                                 {"progressSeconds", entry.progressSeconds}});
                });

    server.Delete("/api/v1/history",
                  [](const httplib::Request&, httplib::Response& response) {
                      lock_guard<mutex> lock(state.guard);
                      state.playback.clearHistory();
                      if (!saveHistory()) {
                          return sendErrorResponse(response, 500, "Could not persist watch history");
                      }
                      sendJsonResponse(response, json{{"items", json::array()}});
                  });

    server.Get("/api/v1/mylist",
               [](const httplib::Request&, httplib::Response& response) {
                   lock_guard<mutex> lock(state.guard);
                   json items = json::array();
                   for (size_t i = 0; i < state.myList.size(); ++i) {
                       MediaItem* item = state.lookup.findById(state.myList[i]);
                       if (item != NULL) items.push_back(mediaJson(*item));
                   }
                   sendJsonResponse(response, json{{"items", items}});
               });

    server.Post("/api/v1/mylist/toggle",
                [](const httplib::Request& request,
                   httplib::Response& response) {
                    json body;
                    if (!parseJson(request, body, response)) return;
                    lock_guard<mutex> lock(state.guard);
                    string id = getString(body, "id");
                    MediaItem* item = state.lookup.findById(id);
                    if (item == NULL) return sendErrorResponse(response, 404, "Media not found");
                    size_t found = state.myList.size();
                    for (size_t i = 0; i < state.myList.size(); ++i) {
                        if (state.myList[i] == id) found = i;
                    }
                    bool added = found == state.myList.size();
                    if (added) {
                        state.myList.push_back(id);
                    } else {
                        state.myList.erase(state.myList.begin() +
                                           static_cast<ptrdiff_t>(found));
                    }
                    if (!saveMyList()) {
                        return sendErrorResponse(response, 500, "Could not persist My List");
                    }
                    sendJsonResponse(response,
                            json{{"id", id},
                                 {"saved", added},
                                 {"count", state.myList.size()}});
                });

    server.Get("/api/v1/nodes",
               [](const httplib::Request&, httplib::Response& response) {
                   lock_guard<mutex> lock(state.guard);
                   json nodes = json::array();
                   for (int i = 0; i < state.nodeCount; ++i) {
                       nodes.push_back(nodeJson(state.nodes[i]));
                   }
                   sendJsonResponse(response, json{{"nodes", nodes}});
               });

    server.Post("/api/v1/nodes",
                [](const httplib::Request& request,
                   httplib::Response& response) {
                    json body;
                    if (!parseJson(request, body, response)) return;
                    if (body.contains("online") && !body["online"].is_boolean()) {
                        return sendErrorResponse(response, 400, "online must be a boolean");
                    }
                    if (body.contains("latencyMs") &&
                        !body["latencyMs"].is_number_integer()) {
                        return sendErrorResponse(response, 400, "latencyMs must be an integer");
                    }
                    string url = getString(body, "url");
                    if (!isValidHttpUrl(url)) {
                        return sendErrorResponse(response, 400,
                                     "Only safe http:// and https:// URLs are allowed");
                    }
                    lock_guard<mutex> lock(state.guard);
                    if (state.nodeCount >= MAX_NODES) {
                        return sendErrorResponse(response, 409, "Node limit reached");
                    }
                    ConnectorNode& node = state.nodes[state.nodeCount++];
                    node.id = "NODE-" + to_string(state.customSourceSequence++);
                    node.name = getString(body, "name", "Custom connector");
                    node.url = url;
                    node.protocol = getString(body, "protocol", "HLS");
                    node.latencyMs = max(0, getInt(body, "latencyMs", 0));
                    node.online = !body.contains("online") ||
                                  (body["online"].is_boolean() &&
                                   body["online"].get<bool>());
                    addLog("Registered connector node " + node.name + ".");
                    sendJsonResponse(response, nodeJson(node), 201);
                });

    server.Patch(R"(/api/v1/nodes/([^/]+))",
                 [](const httplib::Request& request,
                    httplib::Response& response) {
                     json body;
                     if (!parseJson(request, body, response)) return;
                     if (body.contains("online") && !body["online"].is_boolean()) {
                         return sendErrorResponse(response, 400, "online must be a boolean");
                     }
                     if (body.contains("latencyMs") &&
                         !body["latencyMs"].is_number_integer()) {
                         return sendErrorResponse(response, 400, "latencyMs must be an integer");
                     }
                     lock_guard<mutex> lock(state.guard);
                     string id = request.matches[1].str();
                     for (int i = 0; i < state.nodeCount; ++i) {
                         ConnectorNode& node = state.nodes[i];
                         if (node.id != id) continue;
                         if (body.contains("name") && body["name"].is_string()) {
                             node.name = body["name"].get<string>();
                         }
                         if (body.contains("online") &&
                             body["online"].is_boolean()) {
                             node.online = body["online"].get<bool>();
                         }
                         if (body.contains("latencyMs") &&
                             body["latencyMs"].is_number_integer()) {
                             node.latencyMs = body["latencyMs"].get<int>();
                         }
                         addLog("Updated connector node " + node.name + ".");
                         return sendJsonResponse(response, nodeJson(node));
                     }
                     sendErrorResponse(response, 404, "Node not found");
                 });

    server.Post("/api/v1/nodes/ping",
                [](const httplib::Request& request,
                   httplib::Response& response) {
                    json body;
                    if (!parseJson(request, body, response)) return;
                    lock_guard<mutex> lock(state.guard);
                    string id = getString(body, "id");
                    int updated = 0;
                    for (int i = 0; i < state.nodeCount; ++i) {
                        ConnectorNode& node = state.nodes[i];
                        if (!id.empty() && node.id != id) continue;
                        if (node.online) {
                            node.latencyMs =
                                11 + static_cast<int>((state.packetSequence +
                                                       i * 19) %
                                                      89);
                            ++updated;
                        }
                    }
                    addLog("Network sweep completed across " +
                           to_string(updated) + " online nodes.");
                    sendJsonResponse(response,
                            json{{"updated", updated},
                                 {"nodes", [&]() {
                                      json result = json::array();
                                      for (int i = 0; i < state.nodeCount; ++i) {
                                          result.push_back(nodeJson(state.nodes[i]));
                                      }
                                      return result;
                                  }()}});
                });

    server.Get("/api/v1/iptv/epg",
               [](const httplib::Request&, httplib::Response& response) {
                   lock_guard<mutex> lock(state.guard);
                   json channels = json::array();
                   for (int i = 0; i < state.catalog.size(); ++i) {
                       const MediaItem* item = state.catalog.at(i);
                       if (item->type != "live") continue;
                       channels.push_back(
                           json{{"id", item->id},
                                {"title", item->title},
                                {"genre", item->genre},
                                {"now", "Live stream"},
                                {"next", "More from " + item->title},
                                {"sources", item->sourceCount},
                                {"online", onlineLatency(*item) < 100000}});
                   }
                   sendJsonResponse(response, json{{"channels", channels}});
               });

    server.Get("/api/v1/telemetry",
               [](const httplib::Request&, httplib::Response& response) {
                   lock_guard<mutex> lock(state.guard);
                   int online = 0;
                   int total = state.nodeCount;
                   long long rttTotal = 0;
                   for (int i = 0; i < state.nodeCount; ++i) {
                       if (state.nodes[i].online) {
                           ++online;
                           rttTotal += state.nodes[i].latencyMs;
                       }
                   }
                   double avgRtt = online == 0 ? 0.0
                                               : static_cast<double>(rttTotal) /
                                                     online;
                   sendJsonResponse(response,
                           json{{"avgRttMs", avgRtt},
                                {"nodesOnline", online},
                                {"nodesTotal", total},
                                {"threadsPool", SERVER_THREADS},
                                {"bufferFillPct", state.buffer.fillPercentage()},
                                {"throughputMbps",
                                 4.2 + state.buffer.count() * 0.18},
                                {"logs", recentLogs(12)}});
               });

    server.Post("/api/v1/player/open-external",
                [](const httplib::Request& request,
                   httplib::Response& response) {
                    json body;
                    if (!parseJson(request, body, response)) return;
                    string url = getString(body, "url");
                    if (!isValidHttpUrl(url)) {
                        return sendErrorResponse(response, 400,
                                     "Only safe http:// and https:// URLs are allowed");
                    }
                    if (!VideoPlayer::openExternal(url)) {
                        return sendErrorResponse(response, 503,
                                     "VLC or ffplay could not be started. Install one and add it to PATH.");
                    }
                    lock_guard<mutex> lock(state.guard);
                    addLog("Opened an external player for the requested stream.");
                    sendJsonResponse(response, json{{"opened", true}});
                });

    server.Get("/api/v1/debug/dsa-state",
               [](const httplib::Request&, httplib::Response& response) {
                   lock_guard<mutex> lock(state.guard);
                   json packetSlots = json::array();
                   for (int i = 0; i < state.buffer.capacity(); ++i) {
                       MediaPacket packet;
                       bool occupied = state.buffer.slotAt(i, packet);
                       packetSlots.push_back(
                           occupied
                               ? json{{"index", i},
                                      {"occupied", true},
                                      {"sequence", packet.sequence},
                                      {"bytes", packet.bytes},
                                      {"timestamp", packet.timestamp}}
                               : json{{"index", i}, {"occupied", false}});
                   }
                   json heap = json::array();
                   MirrorSource sources[MAX_MEDIA_SOURCES];
                   int sourceCount =
                       state.router.snapshot(sources, MAX_MEDIA_SOURCES);
                   for (int i = 0; i < sourceCount; ++i) {
                       heap.push_back(sourceJson(sources[i]));
                   }
                   vector<EpisodeEntry> episodes(
                       static_cast<size_t>(state.playback.episodeCount()));
                   int episodeCount = state.playback.episodeSnapshot(
                       episodes.data(), static_cast<int>(episodes.size()));
                   json episodeChain = json::array();
                   for (int i = 0; i < episodeCount; ++i) {
                       episodeChain.push_back(episodeJson(episodes[i]));
                   }
                   vector<HistoryEntry> history(
                       static_cast<size_t>(state.playback.historyCount()));
                   int historyCount = state.playback.historySnapshot(
                       history.data(), static_cast<int>(history.size()));
                   json stack = json::array();
                   for (int i = 0; i < historyCount; ++i) {
                       stack.push_back(json{{"id", history[i].mediaId},
                                            {"title", history[i].title},
                                            {"progressSeconds",
                                             history[i].progressSeconds}});
                   }
                   json bucketSizes = json::array();
                   for (int i = 0; i < state.lookup.bucketCount(); ++i) {
                       bucketSizes.push_back(state.lookup.bucketSize(i));
                   }
                   sendJsonResponse(response,
                           json{{"circularQueue",
                                 json{{"capacity", state.buffer.capacity()},
                                      {"count", state.buffer.count()},
                                      {"front", state.buffer.frontIndex()},
                                      {"rear", state.buffer.rearIndex()},
                                      {"slots", packetSlots}}},
                                {"minHeap",
                                 json{{"mediaId", state.routedMediaId},
                                      {"size", sourceCount},
                                      {"arrayOrder", heap}}},
                                {"doublyLinkedList",
                                 json{{"size", episodeCount},
                                      {"chain", episodeChain}}},
                                {"historyStack",
                                 json{{"size", historyCount},
                                      {"topToBottom", stack}}},
                                {"hashTable",
                                 json{{"bucketCount", state.lookup.bucketCount()},
                                      {"itemCount", state.lookup.itemCount()},
                                      {"collisions",
                                       state.lookup.collisionCount()},
                                      {"bucketSizes", bucketSizes}}}});
               });

    // Videos of these two hosts are read by the server, see ChunkStream.h.
    server.Get(R"(/media/(archive|wikimedia)/(.+))",
               [](const httplib::Request& request, httplib::Response& response) {
        const VideoHost host = request.matches[1] == "archive" ? VideoHost::Archive
                                                               : VideoHost::Wikimedia;
        const string path = request.matches[2];
        if (!ChunkStream::isValidPath(host, path)) {
            sendJsonResponse(response, json{{"error", "Invalid media path."}}, 400);
            return;
        }
        const long long start = request.ranges.empty() ? 0 : request.ranges[0].first;
        shared_ptr<ChunkFile> file =
            ChunkStream::isSupported() ? chunkStream.open(host, path, start) : nullptr;
        if (!file) {
            // The browser can still try the original address by itself.
            response.set_redirect(ChunkStream::publicUrl(host, path));
            return;
        }
        auto readerId = make_shared<int>(0);
        auto waitedMs = make_shared<int>(0);
        response.set_content_provider(
            static_cast<size_t>(ChunkStream::sizeOf(*file)),
            ChunkStream::typeOf(*file),
            [file, readerId, waitedMs](size_t offset, size_t length,
                                       httplib::DataSink& sink) {
                long long position = static_cast<long long>(offset);
                if (*readerId == 0) *readerId = ChunkStream::addReader(*file, position);
                vector<char> block(min<size_t>(length, STREAM_BLOCK));
                int count = ChunkStream::read(file, *readerId, position, block.data(),
                                              static_cast<int>(block.size()),
                                              STREAM_POLL_MS);
                if (count < 0) return false;
                if (count == 0) {
                    // httplib checks between calls whether the browser is still there.
                    *waitedMs += STREAM_POLL_MS;
                    return *waitedMs < STREAM_GIVE_UP_MS;
                }
                *waitedMs = 0;
                return sink.write(block.data(), static_cast<size_t>(count));
            },
            [file, readerId](bool) {
                if (*readerId != 0) ChunkStream::removeReader(*file, *readerId);
            });
    });

    server.Get("/", [](const httplib::Request& request,
                       httplib::Response& response) {
        serveStatic(request, response);
    });
    server.Get(R"(/.+)", [](const httplib::Request& request,
                            httplib::Response& response) {
        serveStatic(request, response);
    });

    server.set_error_handler(
        [](const httplib::Request& request, httplib::Response& response) {
            if (response.status == 404 && request.method == "GET" &&
                request.path.compare(0, 5, "/api/") != 0) {
                serveStatic(request, response);
            } else if (response.status == 404) {
                sendErrorResponse(response, 404, "Route not found");
            }
        });
}

#ifdef _WIN32
BOOL WINAPI consoleHandler(DWORD event) {
    if (event == CTRL_C_EVENT || event == CTRL_BREAK_EVENT ||
        event == CTRL_CLOSE_EVENT || event == CTRL_SHUTDOWN_EVENT) {
        running.store(false);
        return TRUE;
    }
    return FALSE;
}
#else
void consoleHandler(int) {
    running.store(false);
}
#endif

}  // namespace

int main() {
    if (!initializeBackend()) {
        cerr << "StreamFlow cannot start without data/catalog.txt." << endl;
        return 1;
    }

    httplib::Server server;
    server.new_task_queue = [] { return new httplib::ThreadPool(SERVER_THREADS); };
    // A browser stops reading while its buffer is full; do not hang up on it.
    server.set_write_timeout(60, 0);
    installRoutes(server);
#ifdef _WIN32
    SetConsoleCtrlHandler(consoleHandler, TRUE);
#else
    signal(SIGINT, consoleHandler);
#endif

    thread serverThread([&server]() {
        if (!server.listen("127.0.0.1", 8080)) {
            serverFailed.store(true);
            running.store(false);
        }
    });

    this_thread::sleep_for(chrono::milliseconds(400));
    if (serverFailed.load()) {
        cerr << "Unable to bind StreamFlow to 127.0.0.1:8080." << endl;
        server.stop();
        serverThread.join();
        return 1;
    }

    cout << "StreamFlow is running at " << SERVER_URL
         << " (loopback only). Press Ctrl+C to exit." << endl;
    VideoPlayer::openAppWindow(SERVER_URL);

    while (running.load()) {
        this_thread::sleep_for(chrono::milliseconds(100));
    }
    server.stop();
    if (serverThread.joinable()) serverThread.join();
    cout << "StreamFlow server stopped cleanly." << endl;
    return serverFailed.load() ? 1 : 0;
}

#include "ChunkStream.h"

#include "HttpRange.h"

#include <algorithm>
#include <cctype>
#include <chrono>
#include <condition_variable>
#include <cstring>
#include <map>
#include <mutex>
#include <thread>
#include <vector>

using namespace std;
using Clock = chrono::steady_clock;

namespace {
// Small chunks reach the viewer about ten times sooner after a skip than
// 256 KB ones, because several arrive together instead of one slowly.
constexpr int CHUNK_SIZE = 64 * 1024;
constexpr int CHUNKS_AHEAD = 128;        // 8 MB in front of the viewer.
constexpr int NEAR_CHUNKS = 48;          // 3 MB: quicker to read on than to reconnect.
constexpr int MAX_OPEN_FILES = 3;
constexpr int MAX_FAILURES_IN_A_ROW = 24;
constexpr int PAUSED_SECONDS = 20;       // Workers stop when nobody reads on.
constexpr int UNWATCHED_SECONDS = 4;     // Sooner once the last viewer left.
constexpr int READ_BLOCK = 16 * 1024;
constexpr int OPEN_ATTEMPTS = 5;
constexpr size_t MAX_PATH_LENGTH = 600;

struct HostRules {
    const char* host;
    const char* folder;       // In front of the path in the public address.
    int workers;              // Connections that download at the same time.
    bool keepsConnection;     // One request delivers many chunks in a row.
    int retryMs;              // Pause after a refused request.
    int cachedChunks;         // Per file, 16 chunks are 1 MB.
};
const HostRules ARCHIVE_RULES{"archive.org", "/download/", 12, false, 400, 768};
const HostRules WIKIMEDIA_RULES{"upload.wikimedia.org", "/", 1, true, 1100, 1536};

const HostRules& rulesOf(VideoHost host) {
    return host == VideoHost::Archive ? ARCHIVE_RULES : WIKIMEDIA_RULES;
}
}  // namespace

struct Chunk {
    vector<char> data;
    int filled = 0;
    bool loading = false;
};

struct ChunkFile {
    string path;                       // Host and path, unique per file.
    const HostRules* rules = nullptr;
    wstring host;
    wstring object;
    string contentType;
    long long size = 0;

    mutex guard;
    condition_variable changed;
    vector<unique_ptr<Chunk>> chunks;  // Null = never requested.
    map<int, long long> readers;       // Reader id -> byte offset.
    int nextReaderId = 1;
    int focusChunk = 0;                // Where the newest reader is.
    int newestReader = 0;
    int cachedChunks = 0;
    int workers = 0;
    int failures = 0;
    Clock::time_point lastUsed = Clock::now();

    int chunkLength(int index) const {
        long long start = static_cast<long long>(index) * CHUNK_SIZE;
        return static_cast<int>(min<long long>(CHUNK_SIZE, size - start));
    }

    bool isComplete(int index) const {
        return chunks[index] && chunks[index]->filled == chunkLength(index);
    }

    // A file that fits into the cache is simply loaded to its end.
    int windowEnd() const {
        int total = static_cast<int>(chunks.size());
        return rules->keepsConnection && total <= rules->cachedChunks
                   ? total : min(total, focusChunk + CHUNKS_AHEAD);
    }

    bool isWanted(int index) const {
        if (index >= focusChunk && index < windowEnd()) return true;
        for (const auto& reader : readers) {
            if (reader.second / CHUNK_SIZE == index) return true;
        }
        return false;
    }

    // First the chunk some reader is waiting for, then the next missing one.
    // 'next' is the chunk an open connection would deliver, or -1.
    int pickChunk(int next = -1) const {
        int total = static_cast<int>(chunks.size());
        auto isFree = [&](int index) {
            return index < total && !isComplete(index) &&
                   !(chunks[index] && chunks[index]->loading);
        };
        auto newest = readers.find(newestReader);
        if (newest != readers.end()) {
            int index = static_cast<int>(newest->second / CHUNK_SIZE);
            if (isFree(index)) return isNear(next, index) && isFree(next) ? next : index;
        }
        for (const auto& reader : readers) {
            int index = static_cast<int>(reader.second / CHUNK_SIZE);
            if (isFree(index)) return index;
        }
        for (int i = focusChunk; i < windowEnd(); ++i) {
            if (isFree(i)) return i;
        }
        return -1;
    }

    static bool isNear(int from, int to) {
        return from >= 0 && to >= from && to - from <= NEAR_CHUNKS;
    }

    // True when the newest reader waits for a chunk that this connection will
    // not deliver soon.
    bool newestIsWaiting(int current) const {
        auto newest = readers.find(newestReader);
        if (newest == readers.end()) return false;
        int index = static_cast<int>(newest->second / CHUNK_SIZE);
        return !isComplete(index) && !(chunks[index] && chunks[index]->loading) &&
               !isNear(current, index);
    }

    void dropFarthestChunk() {
        int farthest = -1;
        int distance = -1;
        for (int i = 0; i < static_cast<int>(chunks.size()); ++i) {
            if (!chunks[i] || chunks[i]->loading || isWanted(i)) continue;
            int gap = abs(i - focusChunk);
            if (gap > distance) {
                distance = gap;
                farthest = i;
            }
        }
        if (farthest < 0) return;
        chunks[farthest].reset();
        --cachedChunks;
    }

    Chunk& chunkAt(int index) {
        if (!chunks[index]) {
            if (cachedChunks >= rules->cachedChunks) dropFarthestChunk();
            chunks[index] = make_unique<Chunk>();
            chunks[index]->data.resize(chunkLength(index));
            ++cachedChunks;
        }
        return *chunks[index];
    }
};

#ifdef _WIN32
namespace {

using httprange::Response;
using httprange::sendRange;

// Copies the response into the chunk as it arrives, so a waiting reader
// does not have to wait for the whole chunk.
bool receiveChunk(ChunkFile& file, int index, HINTERNET request) {
    char block[READ_BLOCK];
    int room;
    {
        lock_guard<mutex> lock(file.guard);
        room = file.chunkLength(index) - file.chunks[index]->filled;
    }
    while (true) {
        // Never read past the chunk: the next bytes belong to the next one.
        DWORD received = 0;
        if (!WinHttpReadData(request, block, min(READ_BLOCK, room), &received)) return false;
        lock_guard<mutex> lock(file.guard);
        Chunk& chunk = *file.chunks[index];
        int count = static_cast<int>(received);
        room -= count;
        memcpy(chunk.data.data() + chunk.filled, block, count);
        chunk.filled += count;
        if (count > 0) file.failures = 0;
        file.changed.notify_all();
        if (chunk.filled == file.chunkLength(index)) return true;
        if (received == 0) return false;
        // The viewer skipped away: free this connection for the new place.
        if (!file.isWanted(index) && file.pickChunk() >= 0) return true;
        if (file.rules->keepsConnection && file.newestIsWaiting(index)) return true;
    }
}

// 'response' may already carry the bytes from 'nextChunk' on.
void downloadLoop(shared_ptr<ChunkFile> file, Response response, int nextChunk) {
    while (true) {
        int index;
        long long first;
        long long last;
        bool continues;
        {
            unique_lock<mutex> lock(file->guard);
            index = file->pickChunk(nextChunk);
            int limit = file->readers.empty() ? UNWATCHED_SECONDS : PAUSED_SECONDS;
            bool idle = Clock::now() - file->lastUsed > chrono::seconds(limit);
            if (idle || file->failures >= MAX_FAILURES_IN_A_ROW) {
                --file->workers;
                file->changed.notify_all();
                return;
            }
            if (index < 0) {
                file->changed.wait_for(lock, chrono::milliseconds(500));
                continue;
            }
            Chunk& chunk = file->chunkAt(index);
            chunk.loading = true;
            continues = index == nextChunk && chunk.filled == 0;
            first = static_cast<long long>(index) * CHUNK_SIZE + chunk.filled;
            last = static_cast<long long>(index) * CHUNK_SIZE +
                   file->chunkLength(index) - 1;
        }

        if (!continues) {
            response = Response();
            if (file->rules->keepsConnection) last = -1;
        }
        bool ok = (continues || sendRange(file->host, file->object, first, last, response)) &&
                  receiveChunk(*file, index, response.request.get());
        {
            lock_guard<mutex> lock(file->guard);
            file->chunks[index]->loading = false;
            bool goesOn = ok && file->rules->keepsConnection && file->isComplete(index);
            nextChunk = goesOn ? index + 1 : -1;
            if (!ok) ++file->failures;
            file->changed.notify_all();
        }
        if (!ok) this_thread::sleep_for(chrono::milliseconds(file->rules->retryMs));
    }
}

// Must be called with file->guard held. Also wakes a file up again after a
// long pause, when its idle workers have stopped.
void startWorkers(const shared_ptr<ChunkFile>& file) {
    file->lastUsed = Clock::now();
    while (file->workers < file->rules->workers) {
        ++file->workers;
        thread(downloadLoop, file, Response(), -1).detach();
    }
}

}  // namespace
#endif

struct ChunkStream::State {
    mutex guard;
    vector<shared_ptr<ChunkFile>> files;  // Most recently used last.
};

ChunkStream::ChunkStream() : state(make_unique<State>()) {}
ChunkStream::~ChunkStream() = default;

bool ChunkStream::isSupported() {
#ifdef _WIN32
    return true;
#else
    return false;
#endif
}

bool ChunkStream::isValidPath(VideoHost host, const string& path) {
    size_t slash = path.find('/');
    if (slash == string::npos || slash == 0 || slash + 1 >= path.size() ||
        path.size() > MAX_PATH_LENGTH) {
        return false;
    }
    const string commons = "wikipedia/commons/";
    if (host == VideoHost::Wikimedia && path.compare(0, commons.size(), commons) != 0) {
        return false;
    }
    for (size_t i = 0; i < slash; ++i) {
        unsigned char c = static_cast<unsigned char>(path[i]);
        if (!isalnum(c) && c != '.' && c != '_' && c != '-') return false;
    }
    if (path[0] == '.' || path.find("/../") != string::npos ||
        path.find("//") != string::npos || path.find('\\') != string::npos ||
        (path.size() >= 3 && path.compare(path.size() - 3, 3, "/..") == 0)) {
        return false;
    }
    return none_of(path.begin(), path.end(), [](char c) {
        return static_cast<unsigned char>(c) < 0x20 || c == 0x7f;
    });
}

string ChunkStream::publicUrl(VideoHost host, const string& path) {
    static const char* HEX = "0123456789ABCDEF";
    string url = string("https://") + rulesOf(host).host + rulesOf(host).folder;
    for (unsigned char c : path) {
        if (isalnum(c) || (c != 0 && strchr("/._-~", c))) {
            url += static_cast<char>(c);
        } else {
            url += '%';
            url += HEX[c >> 4];
            url += HEX[c & 15];
        }
    }
    return url;
}

shared_ptr<ChunkFile> ChunkStream::open(VideoHost host, const string& path,
                                            long long offset) {
#ifdef _WIN32
    const HostRules& rules = rulesOf(host);
    const string key = string(rules.host) + "/" + path;
    {
        lock_guard<mutex> lock(state->guard);
        for (size_t i = 0; i < state->files.size(); ++i) {
            shared_ptr<ChunkFile> file = state->files[i];
            if (file->path != key) continue;
            state->files.erase(state->files.begin() + static_cast<long>(i));
            state->files.push_back(file);
            lock_guard<mutex> fileLock(file->guard);
            file->failures = 0;
            startWorkers(file);
            return file;
        }
    }

    // The Archive answers with a redirect to the server that holds the file.
    // WinHTTP follows it once here; later requests go straight to that server.
    // A host that keeps its connection starts right where the viewer wants.
    const string origin = string("https://") + rules.host;
    const wstring object = httprange::widen(publicUrl(host, path).substr(origin.size()));
    const long long start =
        rules.keepsConnection ? max<long long>(0, offset) / CHUNK_SIZE * CHUNK_SIZE : 0;
    const long long last = rules.keepsConnection ? -1 : CHUNK_SIZE - 1;
    Response response;
    for (int attempt = 0; !sendRange(httprange::widen(rules.host), object, start, last, response);
         ++attempt) {
        const bool busy = response.status == 429;
        if (!busy || attempt + 1 >= OPEN_ATTEMPTS) return nullptr;
        this_thread::sleep_for(chrono::milliseconds(rules.retryMs));
    }

    auto file = make_shared<ChunkFile>();
    file->path = key;
    file->rules = &rules;
    HINTERNET request = response.request.get();
    if (!httprange::finalAddress(request, file->host, file->object)) return nullptr;
    const wstring owner = httprange::widen(rules.host);
    if (file->host.size() < owner.size() ||
        file->host.compare(file->host.size() - owner.size(), owner.size(), owner) != 0) {
        return nullptr;
    }
    file->size = httprange::totalSize(request);
    if (file->size <= 0) return nullptr;
    file->contentType = httprange::readHeader(request, WINHTTP_QUERY_CONTENT_TYPE);
    if (file->contentType.empty()) file->contentType = "application/octet-stream";
    file->chunks.resize(static_cast<size_t>((file->size + CHUNK_SIZE - 1) / CHUNK_SIZE));

    {
        // Another request may have opened the same file in the meantime.
        lock_guard<mutex> lock(state->guard);
        for (const auto& known : state->files) {
            if (known->path == key) return known;
        }
        lock_guard<mutex> fileLock(file->guard);
        // This answer already carries bytes, so the first worker reads them.
        file->focusChunk = static_cast<int>(start / CHUNK_SIZE);
        ++file->workers;
        thread(downloadLoop, file, move(response), file->focusChunk).detach();
        startWorkers(file);
        state->files.push_back(file);
        if (state->files.size() > MAX_OPEN_FILES) state->files.erase(state->files.begin());
    }

    return file;
#else
    (void)path;
    return nullptr;
#endif
}

long long ChunkStream::sizeOf(const ChunkFile& file) { return file.size; }
string ChunkStream::typeOf(const ChunkFile& file) { return file.contentType; }

int ChunkStream::addReader(ChunkFile& file, long long offset) {
    lock_guard<mutex> lock(file.guard);
    int id = file.nextReaderId++;
    file.readers[id] = offset;
    file.newestReader = id;
    file.focusChunk = static_cast<int>(offset / CHUNK_SIZE);
    file.lastUsed = Clock::now();
    file.changed.notify_all();
    return id;
}

void ChunkStream::removeReader(ChunkFile& file, int readerId) {
    lock_guard<mutex> lock(file.guard);
    file.readers.erase(readerId);
    if (readerId != file.newestReader || file.readers.empty()) return;
    // The window goes back to the viewer that is still reading.
    file.newestReader = file.readers.rbegin()->first;
    file.focusChunk = static_cast<int>(file.readers.rbegin()->second / CHUNK_SIZE);
    file.changed.notify_all();
}

int ChunkStream::read(const shared_ptr<ChunkFile>& shared, int readerId,
                        long long offset, char* output, int capacity, int waitMs) {
    ChunkFile& file = *shared;
    if (offset < 0 || offset >= file.size) return -1;
    int index = static_cast<int>(offset / CHUNK_SIZE);
    int inside = static_cast<int>(offset % CHUNK_SIZE);
    unique_lock<mutex> lock(file.guard);
    file.readers[readerId] = offset;
    file.lastUsed = Clock::now();
    if (readerId == file.newestReader && file.focusChunk != index) {
        file.focusChunk = index;
        file.changed.notify_all();
    }
    auto hasBytes = [&] { return file.chunks[index] && file.chunks[index]->filled > inside; };
    auto hasFailed = [&] { return file.failures >= MAX_FAILURES_IN_A_ROW; };
#ifdef _WIN32
    if (!hasFailed()) startWorkers(shared);
#endif
    file.changed.wait_for(lock, chrono::milliseconds(waitMs),
                          [&] { return hasBytes() || hasFailed(); });
    if (!hasBytes()) return hasFailed() ? -1 : 0;
    const Chunk& chunk = *file.chunks[index];
    int count = min(capacity, chunk.filled - inside);
    memcpy(output, chunk.data.data() + inside, count);
    return count;
}

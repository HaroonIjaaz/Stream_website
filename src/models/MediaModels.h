#ifndef STREAMFLOW_MEDIA_MODELS_H
#define STREAMFLOW_MEDIA_MODELS_H

#include <cstdint>
#include <string>

using namespace std;

constexpr int MAX_MEDIA_SOURCES = 8;

// Plain data records shared by every module. A MediaItem is one
// movie/episode/channel; its MirrorSource array holds up to
// MAX_MEDIA_SOURCES alternative stream URLs for the same item.
struct MirrorSource {
    string id;
    string name;
    string url;
    string protocol;
    int latencyMs;
    bool online;

    MirrorSource() : latencyMs(0), online(false) {}
};

struct MediaItem {
    string id;
    string title;
    string subtitle;
    string type;
    string category;
    string genre;
    string year;
    string duration;
    string resolution;
    string posterUrl;
    string description;
    string seriesId;
    double rating;
    int season;
    int episode;
    int sourceCount;
    bool featured;
    MirrorSource sources[MAX_MEDIA_SOURCES];

    MediaItem()
        : rating(0.0), season(0), episode(0), sourceCount(0), featured(false) {}
};

struct MediaPacket {
    uint64_t sequence;
    size_t bytes;
    double timestamp;

    MediaPacket() : sequence(0), bytes(0), timestamp(0.0) {}
};

struct HistoryEntry {
    string mediaId;
    string title;
    double progressSeconds;
};

struct EpisodeEntry {
    string mediaId;
    string title;
    string seriesId;
    int season;
    int episode;
};

#endif

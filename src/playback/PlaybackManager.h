#ifndef STREAMFLOW_PLAYBACK_MANAGER_H
#define STREAMFLOW_PLAYBACK_MANAGER_H

#include "../models/MediaModels.h"

// Episodes = doubly linked list (previous/next in O(1)).
// Watch history = linked stack (push/pop in O(1)).
// Full explanation at the top of PlaybackManager.cpp.
class PlaybackManager {
public:
    PlaybackManager();
    ~PlaybackManager();

    PlaybackManager(const PlaybackManager&) = delete;
    PlaybackManager& operator=(const PlaybackManager&) = delete;

    void setEpisodes(const EpisodeEntry* episodes, int count);
    bool step(bool next, EpisodeEntry& episode);
    bool currentEpisode(EpisodeEntry& episode) const;
    int episodeCount() const;
    int episodeSnapshot(EpisodeEntry* output, int maxItems) const;

    // O(1) push/pop on the custom linked history stack.
    void pushHistory(const HistoryEntry& entry);
    bool popHistory(HistoryEntry& entry);
    bool peekHistory(HistoryEntry& entry) const;
    int historyCount() const;
    int historySnapshot(HistoryEntry* output, int maxItems) const;
    void clearHistory();

private:
    struct EpisodeNode {
        EpisodeEntry value;
        EpisodeNode* previous;
        EpisodeNode* next;
    };

    struct HistoryNode {
        HistoryEntry value;
        HistoryNode* next;
    };

    EpisodeNode* episodeHead;
    EpisodeNode* episodeTail;
    EpisodeNode* current;
    int episodes;
    HistoryNode* historyTop;
    int historyItems;

    void clearEpisodes();
};

#endif

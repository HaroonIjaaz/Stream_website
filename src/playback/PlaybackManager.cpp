// PlaybackManager holds TWO linked structures:
//
// 1) Episode chain = DOUBLY LINKED LIST.
//    Each episode node points to the previous AND the next episode,
//    so "next episode" and "previous episode" are both O(1) steps.
//    episodeHead = first episode, episodeTail = last episode,
//    current = the episode being watched.
//
// 2) Watch history = LINKED STACK (last in, first out).
//    pushHistory puts a node on top, popHistory removes the top node,
//    exactly like a stack of plates. Both are O(1).
#include "PlaybackManager.h"

PlaybackManager::PlaybackManager()
    : episodeHead(nullptr), episodeTail(nullptr), current(nullptr), episodes(0),
      historyTop(nullptr), historyItems(0) {}

PlaybackManager::~PlaybackManager() {
    clearEpisodes();
    clearHistory();
}

void PlaybackManager::clearEpisodes() {
    EpisodeNode* node = episodeHead;
    while (node != nullptr) {
        EpisodeNode* next = node->next;
        delete node;
        node = next;
    }
    episodeHead = nullptr;
    episodeTail = nullptr;
    current = nullptr;
    episodes = 0;
}

// Build the episode list: every new node is attached after the tail,
// and linked in both directions (previous <-> next).
void PlaybackManager::setEpisodes(const EpisodeEntry* episodesList, int count) {
    clearEpisodes();
    for (int i = 0; i < count; ++i) {
        EpisodeNode* node = new EpisodeNode;
        node->value = episodesList[i];
        node->previous = episodeTail;
        node->next = nullptr;
        if (episodeTail != nullptr) {
            episodeTail->next = node;
        } else {
            episodeHead = node;
        }
        episodeTail = node;
        if (current == nullptr) {
            current = node;
        }
        ++episodes;
    }
}

// Move current one node forward (next) or backward (previous).
bool PlaybackManager::step(bool next, EpisodeEntry& episode) {
    if (current == nullptr) {
        return false;
    }
    EpisodeNode* targetNode = next ? current->next : current->previous;
    if (targetNode == nullptr) {
        return false;
    }
    current = targetNode;
    episode = current->value;
    return true;
}

bool PlaybackManager::currentEpisode(EpisodeEntry& episode) const {
    if (current == nullptr) {
        return false;
    }
    episode = current->value;
    return true;
}

int PlaybackManager::episodeCount() const {
    return episodes;
}

int PlaybackManager::episodeSnapshot(EpisodeEntry* output, int maxItems) const {
    int copied = 0;
    for (EpisodeNode* node = episodeHead; node != nullptr && copied < maxItems;
         node = node->next) {
        output[copied++] = node->value;
    }
    return copied;
}

// Push: new node becomes the top, pointing at the old top.
void PlaybackManager::pushHistory(const HistoryEntry& entry) {
    HistoryNode* node = new HistoryNode;
    node->value = entry;
    node->next = historyTop;
    historyTop = node;
    ++historyItems;
}

// Pop: take the top node off and delete it.
bool PlaybackManager::popHistory(HistoryEntry& entry) {
    if (historyTop == nullptr) {
        return false;
    }
    HistoryNode* node = historyTop;
    entry = node->value;
    historyTop = node->next;
    delete node;
    --historyItems;
    return true;
}

bool PlaybackManager::peekHistory(HistoryEntry& entry) const {
    if (historyTop == nullptr) {
        return false;
    }
    entry = historyTop->value;
    return true;
}

int PlaybackManager::historyCount() const {
    return historyItems;
}

int PlaybackManager::historySnapshot(HistoryEntry* output, int maxItems) const {
    int copied = 0;
    for (HistoryNode* node = historyTop; node != nullptr && copied < maxItems;
         node = node->next) {
        output[copied++] = node->value;
    }
    return copied;
}

void PlaybackManager::clearHistory() {
    HistoryEntry entry;
    while (popHistory(entry)) {}
}

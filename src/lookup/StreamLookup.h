#ifndef STREAMFLOW_STREAM_LOOKUP_H
#define STREAMFLOW_STREAM_LOOKUP_H

#include "../models/MediaModels.h"

#include <vector>

// Two indexes: chained hash table for exact ID lookup (average O(1))
// and a prefix trie for title search. See StreamLookup.cpp.
class StreamLookup {
public:
    explicit StreamLookup(int bucketCount = 53);
    ~StreamLookup();

    StreamLookup(const StreamLookup&) = delete;
    StreamLookup& operator=(const StreamLookup&) = delete;

    void clear();
    void insert(MediaItem* item);
    // O(1) expected exact lookup through the chained hash table.
    MediaItem* findById(const string& id) const;
    // O(p + k) prefix traversal and result collection in the custom trie.
    void searchPrefix(const string& prefix,
                      vector<MediaItem*>& output) const;
    int bucketCount() const;
    int itemCount() const;
    int collisionCount() const;
    int bucketSize(int index) const;

private:
    struct HashEntry {
        string key;
        MediaItem* item;
        HashEntry* next;
    };

    struct TrieNode {
        TrieNode* children[37];
        MediaItem* item;
        TrieNode();
    };

    HashEntry** buckets;
    int bucketsLength;
    int entries;
    int collisions;
    TrieNode* root;

    unsigned long hash(const string& value) const;
    static int charIndex(char value);
    static string normalize(const string& value);
    static void collect(TrieNode* node, vector<MediaItem*>& output);
    static void destroyTrie(TrieNode* node);
};

#endif

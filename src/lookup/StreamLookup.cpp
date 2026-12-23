// StreamLookup keeps TWO indexes over the same media items:
//
// 1) HASH TABLE (chained) for exact ID lookup, e.g. findById("MOV-001").
//    hash(id) turns the ID into a bucket number. Items landing in the
//    same bucket form a small linked list (the "chain"). Average O(1).
//
// 2) TRIE (prefix tree) for title search, e.g. searchPrefix("big").
//    Each node is one character; following the letters b -> i -> g
//    reaches every title starting with "big". O(prefix length + results).
#include "StreamLookup.h"

#include <cctype>

namespace {
// Trie children: 26 letters (a-z) + 10 digits (0-9) + 1 "other" slot.
constexpr int TRIE_CHILD_COUNT = 37;
// Starting value of the djb2 hash function (a well-known constant).
constexpr unsigned long HASH_SEED = 5381;
}  // namespace

StreamLookup::TrieNode::TrieNode() : item(nullptr) {
    for (int i = 0; i < TRIE_CHILD_COUNT; ++i) {
        children[i] = nullptr;
    }
}

StreamLookup::StreamLookup(int bucketCount)
    : bucketsLength(bucketCount > 0 ? bucketCount : 1), entries(0),
      collisions(0), root(new TrieNode()) {
    buckets = new HashEntry*[bucketsLength];
    for (int i = 0; i < bucketsLength; ++i) {
        buckets[i] = nullptr;
    }
}

StreamLookup::~StreamLookup() {
    clear();
    destroyTrie(root);
    delete[] buckets;
}

unsigned long StreamLookup::hash(const string& value) const {
    // djb2 hash: start from the seed and mix in one character at a
    // time. (result << 5) + result is just result * 33.
    unsigned long result = HASH_SEED;
    for (size_t i = 0; i < value.size(); ++i) {
        result = ((result << 5) + result) + value[i];
    }
    return result % static_cast<unsigned long>(bucketsLength);
}

int StreamLookup::charIndex(char value) {
    // Which child slot does this character use?
    // 'a'-'z' -> 0-25, '0'-'9' -> 26-35, anything else -> 36.
    unsigned char character = static_cast<unsigned char>(value);
    if (character >= 'a' && character <= 'z') {
        return character - 'a';
    }
    if (character >= '0' && character <= '9') {
        return 26 + character - '0';
    }
    return 36;
}

string StreamLookup::normalize(const string& value) {
    // Keep only letters/digits, all lowercase, so search is forgiving:
    // "Big Buck Bunny!" and "big buck" both become "bigbuck...".
    string normalized;
    for (size_t i = 0; i < value.size(); ++i) {
        unsigned char character = static_cast<unsigned char>(value[i]);
        if (isalnum(character)) {
            normalized.push_back(static_cast<char>(tolower(character)));
        }
    }
    return normalized;
}

void StreamLookup::insert(MediaItem* item) {
    if (item == nullptr) return;
    // Part 1: hash table. Insert at the HEAD of the bucket's chain,
    // which is O(1) because no walking is needed.
    unsigned long index = hash(item->id);
    HashEntry* entry = new HashEntry;
    entry->key = item->id;
    entry->item = item;
    entry->next = buckets[index];
    if (entry->next != nullptr) ++collisions;
    buckets[index] = entry;
    ++entries;

    // Part 2: trie. Walk one node per character of the title,
    // creating nodes that do not exist yet, and store the item
    // at the final node.
    string title = normalize(item->title);
    TrieNode* node = root;
    for (size_t i = 0; i < title.size(); ++i) {
        int childIndex = charIndex(title[i]);
        if (node->children[childIndex] == nullptr) {
            node->children[childIndex] = new TrieNode();
        }
        node = node->children[childIndex];
    }
    node->item = item;
}

MediaItem* StreamLookup::findById(const string& id) const {
    unsigned long index = hash(id);
    for (HashEntry* entry = buckets[index]; entry != nullptr; entry = entry->next) {
        if (entry->key == id) return entry->item;
    }
    return nullptr;
}

// Depth-first walk of a trie subtree: visit this node, then every
// child. Used to gather all titles under a searched prefix.
void StreamLookup::collect(TrieNode* node,
                           vector<MediaItem*>& output) {
    if (node == nullptr) return;
    if (node->item != nullptr) output.push_back(node->item);
    for (int i = 0; i < TRIE_CHILD_COUNT; ++i) {
        collect(node->children[i], output);
    }
}

// Follow the prefix letters down the trie. If any letter is missing,
// no title starts with that prefix. Otherwise collect the subtree.
void StreamLookup::searchPrefix(const string& prefix,
                                vector<MediaItem*>& output) const {
    string normalized = normalize(prefix);
    TrieNode* node = root;
    for (size_t i = 0; i < normalized.size(); ++i) {
        node = node->children[charIndex(normalized[i])];
        if (node == nullptr) return;
    }
    collect(node, output);
}

int StreamLookup::bucketCount() const {
    return bucketsLength;
}

int StreamLookup::itemCount() const {
    return entries;
}

int StreamLookup::collisionCount() const {
    return collisions;
}

int StreamLookup::bucketSize(int index) const {
    if (index < 0 || index >= bucketsLength) return 0;
    int count = 0;
    for (HashEntry* entry = buckets[index]; entry != nullptr; entry = entry->next) {
        ++count;
    }
    return count;
}

void StreamLookup::destroyTrie(TrieNode* node) {
    if (node == nullptr) return;
    for (int i = 0; i < TRIE_CHILD_COUNT; ++i) {
        destroyTrie(node->children[i]);
    }
    delete node;
}

void StreamLookup::clear() {
    for (int i = 0; i < bucketsLength; ++i) {
        HashEntry* entry = buckets[i];
        while (entry != nullptr) {
            HashEntry* next = entry->next;
            delete entry;
            entry = next;
        }
        buckets[i] = nullptr;
    }
    entries = 0;
    collisions = 0;
    destroyTrie(root);
    root = new TrieNode();
}

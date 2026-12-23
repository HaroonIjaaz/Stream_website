# StreamFlow DSA, explained simply

StreamFlow is a local media player. Its backend is C++ and every core
feature is powered by a data structure written by hand in `src/`
(no STL containers for the core logic). This page is the short version;
each `.cpp` file also starts with the same explanation in comments.

| Structure | File | Used for | Main operations |
|---|---|---|---|
| Dynamic array | `src/catalog/CatalogLoader.cpp` | The media catalog | Append O(1) average, access by index O(1) |
| Hash table (chained) | `src/lookup/StreamLookup.cpp` | Find an item by ID, e.g. `MOV-001` | Insert/lookup O(1) average |
| Trie (prefix tree) | `src/lookup/StreamLookup.cpp` | Search titles by prefix, e.g. `big` | Search O(prefix + results) |
| Min-heap | `src/routing/SourceRouter.cpp` | Always pick the fastest mirror | Insert/failover O(log n), best source O(1) |
| Circular queue | `src/buffer/PacketBuffer.cpp` | Packet buffer simulation | Enqueue/dequeue O(1) |
| Doubly linked list | `src/playback/PlaybackManager.cpp` | Previous/next episode | Step O(1) |
| Linked stack | `src/playback/PlaybackManager.cpp` | Watch history (back button) | Push/pop O(1) |
| Insertion sort | `src/routing/SourceRouter.cpp` | Order of the Sources tab | O(n²), at most 8 sources |
| Merge sort, introsort, binary search | `src/main.cpp` | Sort menu, episode order, duplicate check on import | O(n log n), O(log n) |
| Chunk array with sliding window | `src/streaming/ChunkStream.cpp` | Playing and skipping in films | Find a chunk O(1) |

## One by one

### 1. Dynamic array — the catalog
Items live in a plain array. When it fills up, a new array **twice as
big** is allocated and everything is copied. Doubling keeps the average
append cost O(1), and the catalog has no fixed item limit.

### 2. Hash table — find by ID
`hash(id)` converts an ID like `MOV-001` into a bucket number using the
djb2 hash. Items that land in the same bucket form a small linked list
(the chain). Lookup hashes the ID, jumps straight to the bucket, and
walks only that short chain — O(1) on average instead of scanning the
whole catalog.

### 3. Trie — search by title prefix
Titles are stored letter by letter in a tree (`b -> i -> g -> ...`).
Searching `big` means walking three nodes, then collecting every title
in that subtree. Cost depends on the prefix length, not catalog size.
Titles are normalized first (lowercase, letters/digits only), so
`Big Buck` and `big buck` match.

### 4. Min-heap — fastest mirror first
Mirror sources sit in a binary heap ordered by latency, stored in an
array (parent `(i-1)/2`, children `2i+1` and `2i+2`). The root,
`heap[0]`, is always the fastest online mirror. If it fails, it gets a
huge offline penalty and sinks down; the next-best mirror becomes the
root automatically. That is the failover feature.

### 5. Circular queue — packet buffer
A fixed ring of slots with `front` (oldest) and `rear` (newest)
indexes. The `%` operator wraps indexes back to 0 at the end, so no
elements ever shift. Enqueue and dequeue are both O(1).

The website itself uses the same ring idea for the engine log under the
bell (48 messages, in `src/main.cpp`). `PacketBuffer` is reached through
the API only (`/api/v1/buffer/tick`).

### 6. Doubly linked list — episodes
Each episode node points to the previous and next episode, so stepping
forward or backward during playback is a single pointer move, O(1).

### 7. Linked stack — watch history
Every watched item is pushed on top of a linked stack; "back" pops it.
Last in, first out — exactly how browser history behaves. Push and pop
are O(1).

### 8. Sorting and searching
The heap array is only partly sorted, so an insertion sort puts the
Sources tab in order. The sort menu uses `stable_sort` (merge sort), which
keeps the file order for equal ratings. `sort` (introsort) orders episodes
and import URLs, and `binary_search` finds duplicate URLs in O(log n).

### 9. Chunk array with a sliding window — films
A film is split into 64 KB chunks: `chunk = offset / 65536`. The server
loads the 128 chunks ahead of the viewer, and the window jumps when the
viewer skips. The chunk farthest from the viewer is dropped first.

## 30-second explanation

"StreamFlow stores its catalog in a dynamic array, indexes it with a
hash table for ID lookup and a trie for prefix search, ranks stream
mirrors with a min-heap so failover picks the next-fastest source,
buffers packets in a circular queue, chains episodes in a doubly
linked list, and keeps watch history on a linked stack. The C++
backend serves a web client locally, and `/api/v1/debug/dsa-state`
shows the live state of these structures for the demo."

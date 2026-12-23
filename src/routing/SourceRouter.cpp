// SourceRouter = MIN-HEAP of mirror sources.
//
// A heap is a binary tree stored inside a plain array:
//   parent of index i      -> (i - 1) / 2
//   left child of index i  -> i * 2 + 1
//   right child of index i -> i * 2 + 2
// "Min" means the smallest value is always at the root, heap[0].
// Here the value is latency, so heap[0] is always the fastest online
// mirror. Offline mirrors get a huge penalty, so they sink to the bottom.
#include "SourceRouter.h"

namespace {
// Added to an offline source's latency so it can never be chosen
// while any online source exists.
constexpr int OFFLINE_PENALTY_MS = 100000;
}  // namespace

SourceRouter::SourceRouter(int capacity)
    : heap(nullptr), heapSize(0), heapCapacity(capacity > 0 ? capacity : 1) {
    heap = new HeapEntry[heapCapacity];
}

SourceRouter::~SourceRouter() {
    delete[] heap;
}

int SourceRouter::priority(const MirrorSource& source) {
    // Lower priority value = better source. Offline = very bad.
    if (source.online) {
        return source.latencyMs;
    }
    return source.latencyMs + OFFLINE_PENALTY_MS;
}

void SourceRouter::clear() {
    heapSize = 0;
}

bool SourceRouter::load(const MirrorSource* sources, int count) {
    clear();
    if (count > heapCapacity) {
        return false;
    }
    for (int i = 0; i < count; ++i) {
        addSource(sources[i]);
    }
    return true;
}

bool SourceRouter::addSource(const MirrorSource& source) {
    if (heapSize >= heapCapacity) {
        return false;
    }
    // Put the new source in the last free slot, then let it
    // "bubble up" until its parent is smaller than it. O(log n).
    int newIndex = heapSize;
    heap[newIndex].source = source;
    heap[newIndex].effectiveLatency = priority(source);
    ++heapSize;
    siftUp(newIndex);
    return true;
}

// The current best source died: mark it offline (huge penalty) and
// sift it down. The next-best source automatically becomes heap[0].
bool SourceRouter::markCurrentSourceFailed(MirrorSource& nextSource) {
    if (heapSize == 0 || !heap[0].source.online) {
        return false;
    }
    heap[0].source.online = false;
    heap[0].effectiveLatency = priority(heap[0].source);
    siftDown(0);
    return currentSource(nextSource);
}

bool SourceRouter::currentSource(MirrorSource& source) const {
    if (heapSize == 0 || !heap[0].source.online) {
        return false;
    }
    source = heap[0].source;
    return true;
}

int SourceRouter::size() const {
    return heapSize;
}

int SourceRouter::snapshot(MirrorSource* output, int maxItems) const {
    int copied = heapSize;
    if (maxItems < copied) {
        copied = maxItems;
    }
    for (int i = 0; i < copied; ++i) {
        output[i] = heap[i].source;
    }
    return copied;
}

int SourceRouter::sortedSnapshot(MirrorSource* output, int maxItems) const {
    int copied = heapSize;
    if (maxItems < copied) {
        copied = maxItems;
    }
    for (int i = 0; i < copied; ++i) {
        output[i] = heap[i].source;
    }
    // The heap array itself is only partly ordered, so for display we
    // run a simple insertion sort: take each source and slide it left
    // until everything before it is faster. Best source ends up first.
    for (int i = 1; i < copied; ++i) {
        MirrorSource sourceToInsert = output[i];
        int insertPriority = priority(sourceToInsert);
        int j = i - 1;
        while (j >= 0 && priority(output[j]) > insertPriority) {
            output[j + 1] = output[j];
            --j;
        }
        output[j + 1] = sourceToInsert;
    }
    return copied;
}

void SourceRouter::swapEntries(int left, int right) {
    HeapEntry temporary = heap[left];
    heap[left] = heap[right];
    heap[right] = temporary;
}

// Move a node up while it is smaller than its parent.
void SourceRouter::siftUp(int index) {
    while (index > 0) {
        int parent = (index - 1) / 2;
        if (heap[parent].effectiveLatency <= heap[index].effectiveLatency) {
            break;
        }
        swapEntries(parent, index);
        index = parent;
    }
}

// Move a node down, always swapping with its smaller child,
// until both children are bigger than it.
void SourceRouter::siftDown(int index) {
    while (true) {
        int smallest = index;
        int left = index * 2 + 1;
        int right = left + 1;
        if (left < heapSize &&
            heap[left].effectiveLatency < heap[smallest].effectiveLatency) {
            smallest = left;
        }
        if (right < heapSize &&
            heap[right].effectiveLatency < heap[smallest].effectiveLatency) {
            smallest = right;
        }
        if (smallest == index) {
            break;
        }
        swapEntries(index, smallest);
        index = smallest;
    }
}

#ifndef STREAMFLOW_SOURCE_ROUTER_H
#define STREAMFLOW_SOURCE_ROUTER_H

#include "../models/MediaModels.h"

// Min-heap of mirror sources ordered by latency: heap[0] is always
// the fastest online mirror. Full explanation in SourceRouter.cpp.
class SourceRouter {
public:
    explicit SourceRouter(int capacity = 64);
    ~SourceRouter();

    SourceRouter(const SourceRouter&) = delete;
    SourceRouter& operator=(const SourceRouter&) = delete;

    void clear();
    bool load(const MirrorSource* sources, int count);
    bool addSource(const MirrorSource& source);
    // O(log n) source promotion after penalizing the failed root.
    bool markCurrentSourceFailed(MirrorSource& nextSource);
    bool currentSource(MirrorSource& source) const;
    int size() const;
    int snapshot(MirrorSource* output, int maxItems) const;
    int sortedSnapshot(MirrorSource* output, int maxItems) const;

private:
    struct HeapEntry {
        MirrorSource source;
        int effectiveLatency;
    };

    HeapEntry* heap;
    int heapSize;
    int heapCapacity;

    static int priority(const MirrorSource& source);
    void siftUp(int index);
    void siftDown(int index);
    void swapEntries(int left, int right);
};

#endif

#ifndef STREAMFLOW_PACKET_BUFFER_H
#define STREAMFLOW_PACKET_BUFFER_H

#include "../models/MediaModels.h"

// Circular queue of media packets: fixed-size ring array, front =
// oldest packet, rear = newest packet. enqueue/dequeue are O(1).
// Full explanation at the top of PacketBuffer.cpp.
class PacketBuffer {
public:
    explicit PacketBuffer(int capacity = 32);
    ~PacketBuffer();

    PacketBuffer(const PacketBuffer&) = delete;
    PacketBuffer& operator=(const PacketBuffer&) = delete;

    // O(1) enqueue into the circular array.
    bool enqueue(const MediaPacket& packet);
    // O(1) dequeue from the circular array.
    bool dequeue(MediaPacket& packet);
    int count() const;
    int capacity() const;
    int frontIndex() const;
    int rearIndex() const;
    double fillPercentage() const;
    int snapshot(MediaPacket* output, int maxItems) const;
    bool slotUsed(int index) const;
    bool slotAt(int index, MediaPacket& packet) const;

private:
    MediaPacket* slots;
    int bufferCapacity;
    int front;
    int rear;
    int itemCount;
};

#endif

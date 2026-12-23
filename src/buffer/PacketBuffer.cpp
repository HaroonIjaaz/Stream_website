// PacketBuffer = CIRCULAR QUEUE (a ring-shaped array).
//
// Think of a fixed circle of slots. "front" points to the oldest packet,
// "rear" points to the newest packet. When an index reaches the end of
// the array, the % (modulo) operator wraps it back to 0, so the same
// array is reused forever without shifting elements.
// enqueue = add at rear, dequeue = remove from front. Both are O(1).
#include "PacketBuffer.h"

PacketBuffer::PacketBuffer(int capacity)
    : slots(nullptr), bufferCapacity(capacity > 0 ? capacity : 1),
      front(0), rear(-1), itemCount(0) {
    slots = new MediaPacket[bufferCapacity];
}

PacketBuffer::~PacketBuffer() {
    delete[] slots;
}

// Add a packet at the rear. Returns false when the ring is full.
bool PacketBuffer::enqueue(const MediaPacket& packet) {
    if (itemCount == bufferCapacity) {
        return false;
    }
    rear = (rear + 1) % bufferCapacity;
    slots[rear] = packet;
    ++itemCount;
    return true;
}

// Remove the oldest packet from the front (first in, first out).
bool PacketBuffer::dequeue(MediaPacket& packet) {
    if (itemCount == 0) {
        return false;
    }
    packet = slots[front];
    front = (front + 1) % bufferCapacity;
    --itemCount;
    if (itemCount == 0) {
        front = 0;
        rear = -1;
    }
    return true;
}

int PacketBuffer::count() const {
    return itemCount;
}

int PacketBuffer::capacity() const {
    return bufferCapacity;
}

int PacketBuffer::frontIndex() const {
    return itemCount == 0 ? -1 : front;
}

int PacketBuffer::rearIndex() const {
    return itemCount == 0 ? -1 : rear;
}

double PacketBuffer::fillPercentage() const {
    return bufferCapacity == 0 ? 0.0
                               : 100.0 * itemCount / bufferCapacity;
}

int PacketBuffer::snapshot(MediaPacket* output, int maxItems) const {
    // Copy oldest-first, but never more than the caller asked for.
    int copied = itemCount;
    if (maxItems < copied) {
        copied = maxItems;
    }
    for (int i = 0; i < copied; ++i) {
        // (front + i) walks forward; % wraps around the ring.
        output[i] = slots[(front + i) % bufferCapacity];
    }
    return copied;
}

bool PacketBuffer::slotUsed(int index) const {
    if (index < 0 || index >= bufferCapacity) return false;
    for (int i = 0; i < itemCount; ++i) {
        if ((front + i) % bufferCapacity == index) return true;
    }
    return false;
}

bool PacketBuffer::slotAt(int index, MediaPacket& packet) const {
    if (!slotUsed(index)) return false;
    packet = slots[index];
    return true;
}

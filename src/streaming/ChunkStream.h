// ChunkStream = SPARSE CHUNK ARRAY + SLIDING DOWNLOAD WINDOW.
//
// Reads a video from the Internet Archive or Wikimedia and hands it to the
// browser. A file is split into fixed 64 KB chunks, so chunk = offset /
// CHUNK_SIZE is O(1). The window is the part just ahead of the viewer, and
// workers always fill its first missing chunk. Finished chunks stay in memory,
// so skipping back plays at once. When the cache is full, the chunk farthest
// from the viewer is dropped.
//
// The two hosts need opposite treatment:
// - The Internet Archive gives each connection about 25 KB/s, slower than most
//   videos play, so twelve connections download at once.
// - Wikimedia is fast but refuses more than about one request per second, and
//   sends the whole file when a browser asks for a part of it after a skip.
//   One connection stays open and is only replaced when the viewer skips.
#ifndef STREAMFLOW_CHUNK_STREAM_H
#define STREAMFLOW_CHUNK_STREAM_H

#include <memory>
#include <string>

struct ChunkFile;

enum class VideoHost { Archive, Wikimedia };

class ChunkStream {
public:
    ChunkStream();
    ~ChunkStream();

    // False where no HTTPS client is built in (anything but Windows).
    static bool isSupported();

    // Accepts "folder/path/to/file" and nothing that could leave the folder.
    static bool isValidPath(VideoHost host, const std::string& path);
    static std::string publicUrl(VideoHost host, const std::string& path);

    // Finds the file and starts downloading at 'offset'. Null on failure.
    std::shared_ptr<ChunkFile> open(VideoHost host, const std::string& path,
                                      long long offset);

    static long long sizeOf(const ChunkFile& file);
    static std::string typeOf(const ChunkFile& file);

    // A reader is one browser request. Its position steers the workers.
    static int addReader(ChunkFile& file, long long offset);
    static void removeReader(ChunkFile& file, int readerId);

    // Copies up to 'capacity' bytes. Returns 0 if nothing arrived within
    // waitMs, and -1 if the download has failed for good.
    static int read(const std::shared_ptr<ChunkFile>& file, int readerId,
                    long long offset, char* output, int capacity, int waitMs);

private:
    struct State;
    std::unique_ptr<State> state;
};

#endif

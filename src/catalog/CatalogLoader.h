#ifndef STREAMFLOW_CATALOG_LOADER_H
#define STREAMFLOW_CATALOG_LOADER_H

#include <string>
#include "../models/MediaModels.h"

using namespace std;

// Dynamic array of media items that doubles when full (amortized
// O(1) append, no fixed item limit), plus the catalog file parser.
// Full explanation at the top of CatalogLoader.cpp.
class CatalogLoader {
public:
    CatalogLoader();
    ~CatalogLoader();

    CatalogLoader(const CatalogLoader&) = delete;
    CatalogLoader& operator=(const CatalogLoader&) = delete;

    bool load(const string& path);
    bool save(const string& path) const;
    int size() const;
    MediaItem* addItem(const MediaItem& item);
    MediaItem* at(int index);
    const MediaItem* at(int index) const;
    MediaItem* find(const string& id);
    const MediaItem* find(const string& id) const;
    bool addSource(const string& id, const MirrorSource& source);
    bool removeAt(int index);

private:
    MediaItem* items;
    int count;
    int capacity;

    bool ensureCapacity(int required);
    static bool parseLine(const string& line, MediaItem& item);
};

#endif

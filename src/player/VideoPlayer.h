#ifndef STREAMFLOW_VIDEO_PLAYER_H
#define STREAMFLOW_VIDEO_PLAYER_H

#include <string>

class VideoPlayer {
public:
    static bool isSafeHttpUrl(const std::string& url);
    static bool openExternal(const std::string& url);
    static bool openAppWindow(const std::string& url);

private:
    static bool launch(const std::string& executable,
                       const std::string& arguments);
};

#endif

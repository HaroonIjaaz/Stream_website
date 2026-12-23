#include "VideoPlayer.h"

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#endif

#include <string>

bool VideoPlayer::isSafeHttpUrl(const std::string& url) {
    if (url.compare(0, 7, "http://") != 0 &&
        url.compare(0, 8, "https://") != 0) {
        return false;
    }
    if (url.size() > 4096 || url.find("://") == std::string::npos) {
        return false;
    }
    for (size_t i = 0; i < url.size(); ++i) {
        unsigned char c = static_cast<unsigned char>(url[i]);
        if (c <= 0x20 || c == 0x7f || c == '"' || c == '\'' ||
            c == '<' || c == '>' || c == '\\') {
            return false;
        }
    }
    size_t authorityStart = url.find("://") + 3;
    size_t authorityEnd = url.find_first_of("/?#", authorityStart);
    std::string authority = url.substr(
        authorityStart, authorityEnd == std::string::npos
                            ? std::string::npos
                            : authorityEnd - authorityStart);
    return !authority.empty() && authority.find('@') == std::string::npos;
}

bool VideoPlayer::launch(const std::string& executable,
                         const std::string& arguments) {
#ifdef _WIN32
    std::string command = "\"" + executable + "\" " + arguments;
    STARTUPINFOA startup;
    PROCESS_INFORMATION process;
    ZeroMemory(&startup, sizeof(startup));
    ZeroMemory(&process, sizeof(process));
    startup.cb = sizeof(startup);
    BOOL created = CreateProcessA(
        executable.c_str(), &command[0], NULL, NULL, FALSE,
        CREATE_NEW_PROCESS_GROUP | DETACHED_PROCESS, NULL, NULL, &startup,
        &process);
    if (!created) {
        return false;
    }
    CloseHandle(process.hThread);
    CloseHandle(process.hProcess);
    return true;
#else
    (void)executable;
    (void)arguments;
    return false;
#endif
}

bool VideoPlayer::openExternal(const std::string& url) {
    if (!isSafeHttpUrl(url)) {
        return false;
    }
#ifdef _WIN32
    const char* players[] = {"vlc.exe", "ffplay.exe"};
    for (size_t i = 0; i < sizeof(players) / sizeof(players[0]); ++i) {
        if (launch(players[i], "\"" + url + "\"")) {
            return true;
        }
    }
#endif
    return false;
}

bool VideoPlayer::openAppWindow(const std::string& url) {
    if (!isSafeHttpUrl(url)) {
        return false;
    }
#ifdef _WIN32
    const char* browsers[] = {"msedge.exe", "chrome.exe"};
    for (size_t i = 0; i < sizeof(browsers) / sizeof(browsers[0]); ++i) {
        if (launch(browsers[i], "--app=\"" + url + "\"")) {
            return true;
        }
    }
    return launch("rundll32.exe", "url.dll,FileProtocolHandler \"" + url +
                                      "\"");
#else
    return false;
#endif
}

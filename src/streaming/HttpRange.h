// Small WinHTTP helpers: ask an HTTPS server for one part of a file.
// Shared by ArchiveStream and WikimediaStream. Windows only.
#ifndef STREAMFLOW_HTTP_RANGE_H
#define STREAMFLOW_HTTP_RANGE_H

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <winhttp.h>

#include <cctype>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>

namespace httprange {

struct HandleCloser {
    void operator()(void* handle) const { WinHttpCloseHandle(handle); }
};
using Handle = std::unique_ptr<void, HandleCloser>;

struct Response {
    Handle connection;
    Handle request;
    DWORD status = 0;
};

inline std::wstring widen(const std::string& value) {
    return std::wstring(value.begin(), value.end());  // Only used on ASCII.
}

// One session for the whole program, so connections are reused.
inline HINTERNET sharedSession() {
    static HINTERNET session = [] {
        HINTERNET created = WinHttpOpen(L"StreamFlow/1.0",
                                        WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
                                        WINHTTP_NO_PROXY_NAME,
                                        WINHTTP_NO_PROXY_BYPASS, 0);
        if (created) WinHttpSetTimeouts(created, 10000, 10000, 10000, 15000);
        return created;
    }();
    return session;
}

// Requests bytes first..last, or everything from 'first' when last is -1.
// True only for a "206 Partial Content" answer.
inline bool sendRange(const std::wstring& host, const std::wstring& object,
                      long long first, long long last, Response& response) {
    HINTERNET session = sharedSession();
    if (!session) return false;
    response.request.reset();
    response.connection.reset(
        WinHttpConnect(session, host.c_str(), INTERNET_DEFAULT_HTTPS_PORT, 0));
    if (!response.connection) return false;
    response.request.reset(WinHttpOpenRequest(
        response.connection.get(), L"GET", object.c_str(), NULL,
        WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, WINHTTP_FLAG_SECURE));
    if (!response.request) return false;

    HINTERNET request = response.request.get();
    std::wstring range = L"Range: bytes=" + std::to_wstring(first) + L"-" +
                         (last < 0 ? L"" : std::to_wstring(last));
    if (!WinHttpAddRequestHeaders(request, range.c_str(), static_cast<DWORD>(-1),
                                  WINHTTP_ADDREQ_FLAG_ADD) ||
        !WinHttpSendRequest(request, WINHTTP_NO_ADDITIONAL_HEADERS, 0,
                            WINHTTP_NO_REQUEST_DATA, 0, 0, 0) ||
        !WinHttpReceiveResponse(request, NULL)) {
        return false;
    }
    DWORD length = sizeof(response.status);
    return WinHttpQueryHeaders(request,
                               WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                               WINHTTP_HEADER_NAME_BY_INDEX, &response.status,
                               &length, WINHTTP_NO_HEADER_INDEX) &&
           response.status == 206;
}

inline std::string readHeader(HINTERNET request, DWORD header) {
    wchar_t buffer[256];
    DWORD length = sizeof(buffer);
    if (!WinHttpQueryHeaders(request, header, WINHTTP_HEADER_NAME_BY_INDEX,
                             buffer, &length, WINHTTP_NO_HEADER_INDEX)) {
        return "";
    }
    std::string value;
    for (DWORD i = 0; i < length / sizeof(wchar_t); ++i) {
        value += static_cast<char>(buffer[i]);
    }
    return value;
}

// The total file size out of "Content-Range: bytes 0-99/12345", or 0.
inline long long totalSize(HINTERNET request) {
    std::string range = readHeader(request, WINHTTP_QUERY_CONTENT_RANGE);
    size_t slash = range.find('/');
    return slash == std::string::npos ? 0 : std::atoll(range.c_str() + slash + 1);
}

// The address the answer came from, after any redirects.
inline bool finalAddress(HINTERNET request, std::wstring& host, std::wstring& object) {
    wchar_t url[2048];
    DWORD length = sizeof(url);
    if (!WinHttpQueryOption(request, WINHTTP_OPTION_URL, url, &length)) return false;
    std::wstring address(url);
    const std::wstring scheme = L"https://";
    size_t hostEnd = address.find(L'/', scheme.size());
    if (address.compare(0, scheme.size(), scheme) != 0 || hostEnd == std::wstring::npos) {
        return false;
    }
    host = address.substr(scheme.size(), hostEnd - scheme.size());
    object = address.substr(hostEnd);
    return true;
}

}  // namespace httprange
#endif

#endif

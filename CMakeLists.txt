cmake_minimum_required(VERSION 3.16)
project(StreamFlow LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/build")

add_executable(StreamServer
    src/main.cpp
    src/catalog/CatalogLoader.cpp
    src/buffer/PacketBuffer.cpp
    src/routing/SourceRouter.cpp
    src/playback/PlaybackManager.cpp
    src/lookup/StreamLookup.cpp
    src/player/VideoPlayer.cpp
    src/streaming/ChunkStream.cpp
)

target_include_directories(StreamServer PRIVATE src third_party)
target_compile_definitions(StreamServer PRIVATE _WIN32_WINNT=0x0A00)
if(MINGW)
    target_compile_options(StreamServer PRIVATE -Wall -Wextra -O2)
    target_link_libraries(StreamServer PRIVATE ws2_32 wsock32 winhttp)
elseif(MSVC)
    target_compile_options(StreamServer PRIVATE /W4 /O2)
    target_link_libraries(StreamServer PRIVATE ws2_32 wsock32 winhttp)
endif()

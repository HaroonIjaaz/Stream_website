@echo off
setlocal
if not exist build mkdir build
g++ -std=c++17 -O2 -Wall -Wextra -D_WIN32_WINNT=0x0A00 -Isrc -Ithird_party ^
  src\main.cpp src\catalog\CatalogLoader.cpp src\buffer\PacketBuffer.cpp ^
  src\routing\SourceRouter.cpp src\playback\PlaybackManager.cpp ^
  src\lookup\StreamLookup.cpp src\player\VideoPlayer.cpp ^
  src\streaming\ChunkStream.cpp ^
  -lws2_32 -lwsock32 -lwinhttp -o build\StreamServer.exe
if errorlevel 1 exit /b %errorlevel%
echo Built build\StreamServer.exe
endlocal

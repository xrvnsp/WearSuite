# FramePump

A tiny helper that runs on the device during an XR recording so the video is smooth. The reason it is
needed is explained at the top of `FramePump.java`. `framepump.jar` is the compiled copy that gets
embedded in WearSuite (`include_bytes!` in `src/adb.rs`).

Rebuild it after changing the source (needs a JDK and the Android SDK, run from this folder):

```sh
javac -source 8 -target 8 -cp "$ANDROID_HOME/platforms/android-34/android.jar" -d out src/com/wearsuite/recorder/FramePump.java
java -cp "$ANDROID_HOME/build-tools/36.0.0/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 29 \
  --lib "$ANDROID_HOME/platforms/android-34/android.jar" --output framepump.jar out/com/wearsuite/recorder/*.class
```

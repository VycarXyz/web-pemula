const mediabunnyUrl = "https://cdn.jsdelivr.net/npm/mediabunny@1.66.5/+esm";
const maxVideoBytes = 50 * 1024 * 1024;
const targetVideoBytes = 46 * 1024 * 1024;
const minimumVideoBitrate = 32_000;
const maximumCompressionAttempts = 2;
const maximumDisplayWidth = 1920;
const maximumDisplayHeight = 1080;

export async function compressVideo(file, { onProgress = () => {}, onStatus = () => {}, signal } = {}) {
  const throwIfCanceled = () => {
    if (signal?.aborted) throw new Error("Kompresi dibatalkan.");
  };
  throwIfCanceled();
  onStatus("Menyiapkan encoder video perangkat...");
  const {
    ALL_FORMATS,
    BlobSource,
    BufferTarget,
    Conversion,
    Input,
    Mp4OutputFormat,
    Output,
    Quality
  } = await import(mediabunnyUrl);

  const createInput = () => new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const input = createInput();
  const videoTrack = await input.getPrimaryVideoTrack();
  if (!videoTrack) throw new Error("File ini tidak memiliki video yang dapat diproses.");

  const targetSizeNeeded = file.size > maxVideoBytes;
  const duration = targetSizeNeeded ? await input.computeDuration() : 0;
  throwIfCanceled();
  if (targetSizeNeeded && (!Number.isFinite(duration) || duration <= 0)) {
    throw new Error("Durasi video tidak bisa dibaca, jadi ukuran kompresi 50 MB tidak dapat diperkirakan.");
  }
  const audioTracks = targetSizeNeeded ? await input.getAudioTracks() : [];
  const audioTrackSettings = new Map();
  let audioBitrate = 0;
  for (const track of audioTracks) {
    const canDecode = await track.canDecode();
    const sourceBitrate = canDecode ? null : await track.getAverageBitrate();
    const bitrate = canDecode ? 96_000 : sourceBitrate > 0 ? sourceBitrate : 96_000;
    audioTrackSettings.set(track.number, { canDecode, bitrate });
    audioBitrate += bitrate;
  }
  let videoBitrate = targetSizeNeeded
    ? Math.max(minimumVideoBitrate, Math.floor(((targetVideoBytes * 8 / duration) - audioBitrate) * 0.9))
    : null;

  const encode = async (conversionInput, bitrate) => {
    throwIfCanceled();
    const output = new Output({
      format: new Mp4OutputFormat(),
      target: new BufferTarget()
    });
    const conversion = await Conversion.init({
      input: conversionInput,
      output,
      video: async (track) => {
        const displayWidth = await track.getDisplayWidth();
        const displayHeight = await track.getDisplayHeight();
        const scale = Math.min(
          1,
          maximumDisplayWidth / displayWidth,
          maximumDisplayHeight / displayHeight
        );
        const width = Math.max(2, Math.floor(displayWidth * scale / 2) * 2);
        const height = Math.max(2, Math.floor(displayHeight * scale / 2) * 2);
        return {
          codec: "avc",
          quality: bitrate ? new Quality({ bitrate }) : new Quality(0.5),
          hardwareAcceleration: "prefer-hardware",
          width,
          height,
          fit: "contain"
        };
      },
      ...(targetSizeNeeded && audioTracks.length > 0
        ? {
            audio: (track) => {
              const settings = audioTrackSettings.get(track.number);
              return settings?.canDecode
                ? { codec: "aac", quality: new Quality({ bitrate: settings.bitrate }) }
                : {};
            }
          }
        : {})
    });
    if (!conversion.isValid) {
      throw new Error("Browser ini tidak mendukung kompresi video MP4. Coba browser versi terbaru.");
    }
    if (
      audioTracks.some(
        (audioTrack) =>
          !conversion.utilizedTracks.some(
            (track) => track.type === "audio" && track.number === audioTrack.number
          )
      )
    ) {
      throw new Error("Audio video ini tidak dapat dipertahankan oleh browser. Coba file dengan audio yang kompatibel.");
    }

    conversion.onProgress = (progress) => {
      if (Number.isFinite(progress)) onProgress(Math.max(0, Math.min(100, Math.round(progress * 100))));
    };
    const cancelOnAbort = () => conversion.cancel();
    signal?.addEventListener("abort", cancelOnAbort, { once: true });
    try {
      await conversion.execute();
    } finally {
      signal?.removeEventListener("abort", cancelOnAbort);
    }
    throwIfCanceled();

    const buffer = output.target.buffer;
    if (!buffer || buffer.byteLength === 0) throw new Error("Kompresi tidak menghasilkan file video.");
    const baseName = file.name.replace(/\.mp4$/i, "") || "video";
    return new File([buffer], `${baseName}-compressed.mp4`, {
      type: "video/mp4",
      lastModified: Date.now()
    });
  };

  let compressedFile;
  const attempts = targetSizeNeeded ? maximumCompressionAttempts : 1;
  for (let attempt = 0; attempt < attempts; attempt++) {
    onStatus(targetSizeNeeded && attempt > 0
      ? "Menyesuaikan kompresi agar ukuran di bawah 50 MB..."
      : "Mengompres video dengan encoder perangkat...");
    if (attempt > 0) onProgress(0);
    compressedFile = await encode(attempt === 0 ? input : createInput(), videoBitrate);
    if (!targetSizeNeeded || compressedFile.size <= maxVideoBytes) break;

    const adjustedBitrate = Math.max(
      minimumVideoBitrate,
      Math.floor(videoBitrate * (targetVideoBytes / compressedFile.size) * 0.9)
    );
    if (adjustedBitrate >= videoBitrate) break;
    videoBitrate = adjustedBitrate;
  }
  if (targetSizeNeeded && compressedFile.size > maxVideoBytes) {
    throw new Error("Video tetap melebihi 50 MB setelah beberapa percobaan kompresi. Coba video yang lebih pendek.");
  }

  if (!compressedFile) throw new Error("Kompresi tidak menghasilkan file video.");
  return compressedFile;
}

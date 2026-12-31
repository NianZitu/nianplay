// Checks on macOS that the option used by the iPhone player for songs with cuts gives exact positions
// in VBR .mp3 files. Usage: swift test-cuts-ios.swift sweep.mp3   (made by make-sweep.sh)
import AVFoundation

let url = URL(fileURLWithPath: CommandLine.arguments[1])

// Position really read at `at` seconds, minus the position asked for (tone = 300 + 5·t Hz)
func seekError(precise: Bool, at: Double) throws -> Double {
    let asset = AVURLAsset(url: url, options: precise ? [AVURLAssetPreferPreciseDurationAndTimingKey: true] : nil)
    let track = asset.tracks(withMediaType: .audio)[0]
    let reader = try AVAssetReader(asset: asset)
    reader.timeRange = CMTimeRange(start: CMTime(seconds: at, preferredTimescale: 44100),
                                   duration: CMTime(seconds: 0.7, preferredTimescale: 44100))
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
        AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false,
        AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false,
        AVNumberOfChannelsKey: 1, AVSampleRateKey: 44100
    ])
    reader.add(output)
    guard reader.startReading() else { throw reader.error ?? NSError(domain: "reader", code: 1) }
    var samples: [Int16] = []
    while let buffer = output.copyNextSampleBuffer(), let block = CMSampleBufferGetDataBuffer(buffer) {
        let bytes = CMBlockBufferGetDataLength(block)
        var chunk = [Int16](repeating: 0, count: bytes / 2)
        CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: bytes, destination: &chunk)
        samples += chunk
    }
    // The first moments after a seek are not clean (an MP3 frame needs data of the ones before it),
    // and a single wave counted wrong means 0.5 s: measure after them
    var first = -1, last = -1, crossings = 0
    for i in 6615..<min(samples.count, 28665) where samples[i - 1] < 0 && samples[i] >= 0 {
        if first < 0 { first = i } else { crossings += 1 }
        last = i
    }
    let frequency = Double(crossings) * 44100 / Double(last - first)
    return (frequency - 300) / 5 - Double(first + last) / 2 / 44100 - at
}

var ok = true
for at in [63.0, 120, 250, 650, 800] {
    let before = try seekError(precise: false, at: at)
    let now = try seekError(precise: true, at: at)
    print(String(format: "position %.0f s: default off by %.2f s, precise off by %.2f s", at, before, now))
    if abs(now) > 0.3 { ok = false }
}
exit(ok ? 0 : 1)

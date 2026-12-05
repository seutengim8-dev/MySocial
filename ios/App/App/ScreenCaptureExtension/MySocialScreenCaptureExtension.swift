import CoreImage
import CoreMedia
import QuartzCore
import ReplayKit
import UIKit
import AudioToolbox

final class MySocialScreenCaptureExtension: RPBroadcastSampleHandler {
    private let appGroup = "group.com.seutengim8.mysocial"
    private let maximumEdge: CGFloat = 960
    private let minimumFrameInterval: CFTimeInterval = 0.083
    private let imageContext = CIContext()
    private var lastFrameTime: CFTimeInterval = 0
    private var audioSequence: UInt64 = 0

    override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup) else {
            finishBroadcastWithError(NSError(
                domain: "MySocialScreenCapture",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "MySocial App Group is not configured."]
            ))
            return
        }
        try? FileManager.default.removeItem(at: container.appendingPathComponent("screen-state"))
        clearAudioQueue(in: container)
        audioSequence = 0
        lastFrameTime = 0
    }

    override func processSampleBuffer(_ sampleBuffer: CMSampleBuffer, with sampleBufferType: RPSampleBufferType) {
        if sampleBufferType == .audioApp {
            writeAudioSample(sampleBuffer)
            return
        }
        guard sampleBufferType == .video else { return }

        let now = CACurrentMediaTime()
        guard now - lastFrameTime >= minimumFrameInterval else { return }
        lastFrameTime = now

        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer),
              let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup) else {
            return
        }

        let image = CIImage(cvPixelBuffer: pixelBuffer)
        let scale = min(1, maximumEdge / max(image.extent.width, image.extent.height))
        let scaledImage = image.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
        guard let cgImage = imageContext.createCGImage(scaledImage, from: scaledImage.extent),
              let jpeg = UIImage(cgImage: cgImage).jpegData(compressionQuality: 0.72) else {
            return
        }

        do {
            try jpeg.write(to: container.appendingPathComponent("screen-frame.jpg"), options: .atomic)
        } catch {
            finishBroadcastWithError(error)
        }
    }

    override func broadcastPaused() {}
    override func broadcastResumed() {}

    override func broadcastFinished() {
        guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup) else {
            return
        }
        try? FileManager.default.removeItem(at: container.appendingPathComponent("screen-frame.jpg"))
        try? Data("ended".utf8).write(to: container.appendingPathComponent("screen-state"), options: .atomic)
    }

    private func writeAudioSample(_ sampleBuffer: CMSampleBuffer) {
        guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup),
              let formatDescription = CMSampleBufferGetFormatDescription(sampleBuffer),
              let streamDescription = CMAudioFormatDescriptionGetStreamBasicDescription(formatDescription),
              let blockBuffer = CMSampleBufferGetDataBuffer(sampleBuffer) else {
            return
        }
        let format = streamDescription.pointee
        guard format.mFormatID == kAudioFormatLinearPCM,
              format.mChannelsPerFrame > 0,
              format.mChannelsPerFrame <= 8,
              format.mBitsPerChannel == 16 || format.mBitsPerChannel == 32 else {
            return
        }

        let byteCount = CMBlockBufferGetDataLength(blockBuffer)
        guard byteCount > 0 else { return }
        var pcmData = Data(count: byteCount)
        let copyStatus = pcmData.withUnsafeMutableBytes { destination in
            CMBlockBufferCopyDataBytes(
                blockBuffer,
                atOffset: 0,
                dataLength: byteCount,
                destination: destination.baseAddress!
            )
        }
        guard copyStatus == kCMBlockBufferNoErr else { return }

        let isFloat = (format.mFormatFlags & kAudioFormatFlagIsFloat) != 0
        guard format.mBitsPerChannel != 32 || isFloat else { return }
        let flags: UInt8 =
            (isFloat ? 1 : 0) |
            ((format.mFormatFlags & kAudioFormatFlagIsNonInterleaved) != 0 ? 2 : 0) |
            ((format.mFormatFlags & kAudioFormatFlagIsBigEndian) != 0 ? 4 : 0)
        var packet = Data()
        var sampleRate = UInt32(format.mSampleRate.rounded()).littleEndian
        withUnsafeBytes(of: &sampleRate) { packet.append(contentsOf: $0) }
        packet.append(UInt8(format.mChannelsPerFrame))
        packet.append(UInt8(format.mBitsPerChannel))
        packet.append(flags)
        packet.append(0)
        packet.append(pcmData)

        audioSequence &+= 1
        let filename = String(format: "screen-audio-%08llu.bin", audioSequence)
        let destination = container.appendingPathComponent(filename)
        do {
            try packet.write(to: destination, options: .atomic)
            pruneAudioQueue(in: container)
        } catch {
            finishBroadcastWithError(error)
        }
    }

    private func clearAudioQueue(in container: URL) {
        guard let files = try? FileManager.default.contentsOfDirectory(
            at: container,
            includingPropertiesForKeys: nil
        ) else {
            return
        }
        for file in files where file.lastPathComponent.hasPrefix("screen-audio-") {
            try? FileManager.default.removeItem(at: file)
        }
    }

    private func pruneAudioQueue(in container: URL) {
        guard let files = try? FileManager.default.contentsOfDirectory(
            at: container,
            includingPropertiesForKeys: nil
        ) else {
            return
        }
        let audioFiles = files
            .filter { $0.lastPathComponent.hasPrefix("screen-audio-") }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
        for file in audioFiles.dropLast(40) {
            try? FileManager.default.removeItem(at: file)
        }
    }
}

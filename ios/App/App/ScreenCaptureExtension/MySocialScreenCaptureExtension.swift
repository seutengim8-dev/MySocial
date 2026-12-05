import CoreImage
import QuartzCore
import ReplayKit
import UIKit

final class MySocialScreenCaptureExtension: RPBroadcastSampleHandler {
    private let appGroup = "group.com.seutengim8.mysocial"
    private let maximumEdge: CGFloat = 960
    private let minimumFrameInterval: CFTimeInterval = 0.083
    private let imageContext = CIContext()
    private var lastFrameTime: CFTimeInterval = 0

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
        lastFrameTime = 0
    }

    override func processSampleBuffer(_ sampleBuffer: CMSampleBuffer, with sampleBufferType: RPSampleBufferType) {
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
}

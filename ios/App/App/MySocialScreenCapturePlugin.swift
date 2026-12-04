import Foundation
import ReplayKit
import Capacitor
import UIKit

@objc(MySocialScreenCapturePlugin)
public class MySocialScreenCapturePlugin: CAPPlugin, CAPBridgedPlugin, RPBroadcastActivityViewControllerDelegate {
    public let identifier = "MySocialScreenCapturePlugin"
    public let jsName = "MySocialScreenCapture"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise)
    ]

    private let appGroup = "group.com.seutengim8.mysocial"
    private var broadcastController: RPBroadcastController?
    private var pendingStartCall: CAPPluginCall?
    private var frameTimer: Timer?
    private var lastFrameDate: Date?
    private var endedStateSent = false

    @objc public func start(_ call: CAPPluginCall) {
        guard broadcastController?.isBroadcasting != true else {
            call.resolve()
            return
        }
        guard pendingStartCall == nil else {
            call.reject("이미 화면 공유 선택 창이 열려 있어.")
            return
        }
        guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup) else {
            call.reject("화면 공유용 App Group이 설정되지 않았어.")
            return
        }
        try? FileManager.default.removeItem(at: container.appendingPathComponent("screen-frame.jpg"))
        try? FileManager.default.removeItem(at: container.appendingPathComponent("screen-state"))

        pendingStartCall = call
        bridge?.saveCall(call)
        call.keepAlive = true
        RPBroadcastActivityViewController.load(
            withPreferredExtension: "com.seutengim8.mysocial.broadcast"
        ) { [weak self] activityController, error in
            DispatchQueue.main.async {
                guard let self else { return }
                guard let activityController, error == nil else {
                    self.finishStart(call, error: error ?? NSError(
                        domain: "MySocialScreenCapture",
                        code: 1,
                        userInfo: [NSLocalizedDescriptionKey: "화면 공유 선택 창을 열지 못했어."]
                    ))
                    return
                }
                activityController.delegate = self
                self.bridge?.viewController?.present(activityController, animated: true)
            }
        }
    }

    public func broadcastActivityViewController(
        _ broadcastActivityViewController: RPBroadcastActivityViewController,
        didFinishWith broadcastController: RPBroadcastController?,
        error: Error?
    ) {
        broadcastActivityViewController.dismiss(animated: true)
        guard let call = pendingStartCall else { return }
        guard let broadcastController, error == nil else {
            finishStart(call, error: error ?? NSError(
                domain: "MySocialScreenCapture",
                code: 2,
                userInfo: [NSLocalizedDescriptionKey: "화면 공유가 취소됐어."]
            ))
            return
        }

        self.broadcastController = broadcastController
        broadcastController.startBroadcast { [weak self] error in
            DispatchQueue.main.async {
                guard let self else { return }
                if let error {
                    self.broadcastController = nil
                    self.finishStart(call, error: error)
                    return
                }
                self.endedStateSent = false
                self.lastFrameDate = nil
                self.startFramePolling()
                self.finishStart(call, error: nil)
            }
        }
    }

    @objc public func stop(_ call: CAPPluginCall) {
        frameTimer?.invalidate()
        frameTimer = nil
        guard let controller = broadcastController, controller.isBroadcasting else {
            broadcastController = nil
            call.resolve()
            return
        }
        bridge?.saveCall(call)
        call.keepAlive = true
        controller.finishBroadcast { [weak self] error in
            DispatchQueue.main.async {
                self?.broadcastController = nil
                call.keepAlive = false
                self?.bridge?.releaseCall(call)
                if let error {
                    call.reject("화면 공유를 종료하지 못했어.", nil, error)
                } else {
                    call.resolve()
                }
            }
        }
    }

    private func finishStart(_ call: CAPPluginCall, error: Error?) {
        pendingStartCall = nil
        call.keepAlive = false
        bridge?.releaseCall(call)
        if let error {
            call.reject(error.localizedDescription, nil, error)
        } else {
            call.resolve()
        }
    }

    private func startFramePolling() {
        frameTimer?.invalidate()
        frameTimer = Timer.scheduledTimer(withTimeInterval: 0.15, repeats: true) { [weak self] _ in
            self?.readLatestFrame()
        }
    }

    private func readLatestFrame() {
        guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup) else {
            return
        }
        let frameURL = container.appendingPathComponent("screen-frame.jpg")
        if let attributes = try? FileManager.default.attributesOfItem(atPath: frameURL.path),
           let modified = attributes[.modificationDate] as? Date,
           modified != lastFrameDate,
           let data = try? Data(contentsOf: frameURL) {
            lastFrameDate = modified
            notifyListeners("frame", data: ["data": data.base64EncodedString()])
        }

        let stateURL = container.appendingPathComponent("screen-state")
        if !endedStateSent,
           let state = try? String(contentsOf: stateURL, encoding: .utf8),
           state == "ended" {
            endedStateSent = true
            frameTimer?.invalidate()
            frameTimer = nil
            broadcastController = nil
            notifyListeners("ended", data: [:])
        }
    }

    deinit {
        frameTimer?.invalidate()
    }
}

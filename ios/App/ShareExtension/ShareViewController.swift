import UIKit
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
    private let textView = UITextView()
    private let statusLabel = UILabel()
    private let openButton = UIButton(type: .system)
    private let copyButton = UIButton(type: .system)
    private let closeButton = UIButton(type: .system)
    private var sharedText = ""
    private var didAutoOpen = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground

        let titleLabel = UILabel()
        titleLabel.text = "MySocial"
        titleLabel.font = .boldSystemFont(ofSize: 20)

        statusLabel.text = "공유한 문장을 불러오는 중…"
        statusLabel.font = .systemFont(ofSize: 13)
        statusLabel.textColor = .secondaryLabel
        statusLabel.numberOfLines = 0

        textView.font = .systemFont(ofSize: 15)
        textView.layer.borderColor = UIColor.separator.cgColor
        textView.layer.borderWidth = 1
        textView.layer.cornerRadius = 10
        textView.isEditable = false

        openButton.setTitle("MySocial에서 톤 검사하기", for: .normal)
        openButton.titleLabel?.font = .boldSystemFont(ofSize: 15)
        openButton.backgroundColor = UIColor(red: 0.43, green: 0.55, blue: 1.0, alpha: 1.0)
        openButton.setTitleColor(.white, for: .normal)
        openButton.layer.cornerRadius = 10
        openButton.contentEdgeInsets = UIEdgeInsets(top: 12, left: 14, bottom: 12, right: 14)
        openButton.addTarget(self, action: #selector(openTapped), for: .touchUpInside)

        copyButton.setTitle("문장 복사", for: .normal)
        copyButton.addTarget(self, action: #selector(copyTapped), for: .touchUpInside)

        closeButton.setTitle("닫기", for: .normal)
        closeButton.addTarget(self, action: #selector(closeTapped), for: .touchUpInside)

        let buttonRow = UIStackView(arrangedSubviews: [copyButton, closeButton])
        buttonRow.axis = .horizontal
        buttonRow.spacing = 16
        buttonRow.alignment = .center
        buttonRow.distribution = .equalCentering

        let stack = UIStackView(arrangedSubviews: [titleLabel, statusLabel, textView, openButton, buttonRow])
        stack.axis = .vertical
        stack.spacing = 12
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)

        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 16),
            stack.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 18),
            stack.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -18),
            textView.heightAnchor.constraint(greaterThanOrEqualToConstant: 120)
        ])

        extractSharedText()
    }

    private func extractSharedText() {
        guard let items = extensionContext?.inputItems as? [NSExtensionItem], !items.isEmpty else {
            finishWithText("")
            return
        }
        let group = DispatchGroup()
        let lock = NSLock()
        var collected: [String] = []
        func append(_ value: String) {
            let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { return }
            lock.lock()
            if !collected.contains(trimmed) { collected.append(trimmed) }
            lock.unlock()
        }
        func load(_ attachment: NSItemProvider, _ typeId: String) {
            guard attachment.hasItemConformingToTypeIdentifier(typeId) else { return }
            group.enter()
            attachment.loadItem(forTypeIdentifier: typeId, options: nil) { data, _ in
                if let string = data as? String {
                    append(string)
                } else if let url = data as? URL {
                    append(url.absoluteString)
                } else if let data = data as? Data, let string = String(data: data, encoding: .utf8) {
                    append(string)
                } else if let attr = data as? NSAttributedString {
                    append(attr.string)
                }
                group.leave()
            }
        }
        for item in items {
            if let attr = item.attributedContentText?.string { append(attr) }
            for attachment in item.attachments ?? [] {
                load(attachment, UTType.plainText.identifier)
                load(attachment, UTType.url.identifier)
            }
        }
        group.notify(queue: .main) { [weak self] in
            lock.lock()
            let text = collected.joined(separator: "\n")
            lock.unlock()
            self?.finishWithText(text)
        }
    }

    private func finishWithText(_ text: String) {
        sharedText = text
        textView.text = text
        if text.isEmpty {
            statusLabel.text = "공유할 텍스트가 없어요. 문장을 복사해 MySocial 앱에 붙여넣어 주세요."
            openButton.isEnabled = false
            openButton.alpha = 0.5
            return
        }
        statusLabel.text = "MySocial 앱에서 톤 검사와 번역을 이어서 해요."
        if !didAutoOpen {
            didAutoOpen = true
            openHostApp()
        }
    }

    private func openHostApp() {
        guard !sharedText.isEmpty else { return }
        var comps = URLComponents()
        comps.scheme = "mysocial"
        comps.host = "share"
        comps.queryItems = [URLQueryItem(name: "text", value: sharedText)]
        guard let url = comps.url else {
            statusLabel.text = "앱 주소를 만들지 못했어요."
            return
        }
        extensionContext?.open(url) { [weak self] success in
            DispatchQueue.main.async {
                if success {
                    self?.extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
                } else {
                    self?.statusLabel.text = "자동으로 앱을 열지 못했어요. ‘MySocial에서 톤 검사하기’를 눌러 주세요."
                }
            }
        }
    }

    @objc private func openTapped() {
        openHostApp()
    }

    @objc private func copyTapped() {
        UIPasteboard.general.string = sharedText
        statusLabel.text = "복사했어요. MySocial 앱 톤 탭에 붙여넣어 주세요."
    }

    @objc private func closeTapped() {
        extensionContext?.cancelRequest(withError: NSError(domain: "com.seutengim8.mysocial.share", code: 0, userInfo: nil))
    }
}

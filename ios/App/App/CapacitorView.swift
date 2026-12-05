import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> AppViewController {
        AppViewController()
    }

    public func updateUIViewController(_ vc: AppViewController, context: Context) {}
}

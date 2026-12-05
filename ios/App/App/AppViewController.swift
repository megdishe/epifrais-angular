import Capacitor

/// Contrôleur du pont Capacitor : enregistre le plugin OCR local de l'application.
class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(ReceiptOCRPlugin())
    }
}

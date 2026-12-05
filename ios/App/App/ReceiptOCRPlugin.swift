import Capacitor
import Vision
import UIKit

/// Lecture de texte 100 % locale (Apple Vision). Aucune donnée ne quitte l'appareil.
@objc(ReceiptOCRPlugin)
public class ReceiptOCRPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ReceiptOCRPlugin"
    public let jsName = "ReceiptOCR"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "recognize", returnType: CAPPluginReturnPromise)
    ]

    @objc func recognize(_ call: CAPPluginCall) {
        guard var b64 = call.getString("image") else { return call.reject("image manquante") }
        if let comma = b64.firstIndex(of: ","), b64.hasPrefix("data:") { b64 = String(b64[b64.index(after: comma)...]) }
        guard let data = Data(base64Encoded: b64, options: .ignoreUnknownCharacters),
              let image = UIImage(data: data), let cg = image.cgImage else { return call.reject("image illisible") }

        let request = VNRecognizeTextRequest { req, error in
            if let error = error { return call.reject(error.localizedDescription) }
            let observations = (req.results as? [VNRecognizedTextObservation]) ?? []
            let lines: [[String: Any]] = observations.compactMap { obs in
                guard let top = obs.topCandidates(1).first else { return nil }
                let r = obs.boundingBox // origine en bas à gauche, valeurs 0…1
                return ["text": top.string, "x": r.minX, "y": 1 - r.maxY, "w": r.width, "h": r.height, "confidence": top.confidence]
            }
            call.resolve(["lines": lines])
        }
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = false // évite de « corriger » les chiffres
        request.recognitionLanguages = ["fr-FR", "en-US"]
        if #available(iOS 16.0, *) { request.automaticallyDetectsLanguage = false }

        let orientation = CGImagePropertyOrientation(image.imageOrientation)
        DispatchQueue.global(qos: .userInitiated).async {
            do { try VNImageRequestHandler(cgImage: cg, orientation: orientation, options: [:]).perform([request]) }
            catch { call.reject(error.localizedDescription) }
        }
    }
}

private extension CGImagePropertyOrientation {
    init(_ o: UIImage.Orientation) {
        switch o {
        case .up: self = .up
        case .upMirrored: self = .upMirrored
        case .down: self = .down
        case .downMirrored: self = .downMirrored
        case .left: self = .left
        case .leftMirrored: self = .leftMirrored
        case .right: self = .right
        case .rightMirrored: self = .rightMirrored
        @unknown default: self = .up
        }
    }
}

import Foundation
import MapKit
import Combine

struct ResolvedAddress: Identifiable, Hashable {
    let id = UUID()
    let title: String
    let address: String
    let coordinate: CLLocationCoordinate2D

    static func == (lhs: ResolvedAddress, rhs: ResolvedAddress) -> Bool {
        lhs.id == rhs.id
    }

    func hash(into hasher: inout Hasher) {
        hasher.combine(id)
    }
}

/// Native Apple Maps live address autocomplete (`MKLocalSearchCompleter`) — zero API keys, instant results.
@MainActor
final class AddressSearchService: NSObject, ObservableObject {
    @Published var query: String = "" {
        didSet {
            let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.count < 2 {
                suggestions = []
            } else {
                completer.queryFragment = trimmed
            }
        }
    }
    @Published var suggestions: [MKLocalSearchCompletion] = []
    @Published var isResolving = false

    private let completer = MKLocalSearchCompleter()

    override init() {
        super.init()
        completer.delegate = self
        completer.resultTypes = [.address, .pointOfInterest]
        // Default regional bias around Cambridge / Waterloo Region, Ontario
        completer.region = MKCoordinateRegion(
            center: CLLocationCoordinate2D(latitude: 43.3601, longitude: -80.3127),
            span: MKCoordinateSpan(latitudeDelta: 0.35, longitudeDelta: 0.35)
        )
    }

    func updateBias(center: CLLocationCoordinate2D) {
        completer.region = MKCoordinateRegion(
            center: center,
            span: MKCoordinateSpan(latitudeDelta: 0.35, longitudeDelta: 0.35)
        )
    }

    func resolve(_ completion: MKLocalSearchCompletion) async -> ResolvedAddress? {
        isResolving = true
        defer { isResolving = false }

        let request = MKLocalSearch.Request(completion: completion)
        let search = MKLocalSearch(request: request)
        do {
            let response = try await search.start()
            guard let item = response.mapItems.first else { return nil }
            let coord = item.placemark.coordinate
            let formatted = [
                completion.title,
                completion.subtitle
            ]
            .filter { !$0.isEmpty }
            .joined(separator: ", ")

            return ResolvedAddress(
                title: completion.title,
                address: formatted.isEmpty ? completion.title : formatted,
                coordinate: coord
            )
        } catch {
            return nil
        }
    }
}

extension AddressSearchService: MKLocalSearchCompleterDelegate {
    nonisolated func completerDidUpdateResults(_ completer: MKLocalSearchCompleter) {
        let items = Array(completer.results.prefix(6))
        Task { @MainActor in
            self.suggestions = items
        }
    }

    nonisolated func completer(_ completer: MKLocalSearchCompleter, didFailWithError error: Error) {
        Task { @MainActor in
            self.suggestions = []
        }
    }
}

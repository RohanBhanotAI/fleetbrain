import Foundation
import CarPlay
import Combine

/// Native Apple CarPlay Driving Task Scene Delegate (`com.apple.developer.carplay-driving-task`).
/// Renders glanceable, Apple HIG-compliant visit lists, live weather/CRA mileage,
/// and 1-tap Apple Maps CarPlay turn-by-turn handoff.
final class CarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate {
    private var interfaceController: CPInterfaceController?
    private var cancellables = Set<AnyCancellable>()

    func templateApplicationScene(
        _ templateApplicationScene: CPTemplateApplicationScene,
        didConnect interfaceController: CPInterfaceController
    ) {
        self.interfaceController = interfaceController

        Task { @MainActor in
            let store = FleetStore.shared
            store.locationManager.requestPermissionAndStart()
            await store.bootstrap()
            self.pushRootTemplate()

            store.$activeRoute
                .receive(on: RunLoop.main)
                .sink { [weak self] _ in
                    self?.refreshRootTemplate()
                }
                .store(in: &self.cancellables)

            store.$weather
                .receive(on: RunLoop.main)
                .sink { [weak self] _ in
                    self?.refreshRootTemplate()
                }
                .store(in: &self.cancellables)
        }
    }

    func templateApplicationScene(
        _ templateApplicationScene: CPTemplateApplicationScene,
        didDisconnectInterfaceController interfaceController: CPInterfaceController
    ) {
        self.interfaceController = nil
        self.cancellables.removeAll()
    }

    @MainActor
    private func pushRootTemplate() {
        let root = buildVisitsListTemplate()
        interfaceController?.setRootTemplate(root, animated: true, completion: nil)
    }

    @MainActor
    private func refreshRootTemplate() {
        guard let root = interfaceController?.rootTemplate as? CPListTemplate else {
            pushRootTemplate()
            return
        }
        root.updateSections(buildSections())
    }

    @MainActor
    private func buildVisitsListTemplate() -> CPListTemplate {
        let template = CPListTemplate(title: "FleetBrain", sections: buildSections())
        template.emptyViewTitleVariants = ["No Visits Queued"]
        template.emptyViewSubtitleVariants = ["Add visits on your iPhone to see them on CarPlay"]

        let delayButton = CPBarButton(title: "+15m Late") { [weak self] _ in
            Task { @MainActor in
                await FleetStore.shared.adjustDelay(deltaMin: 15)
                self?.refreshRootTemplate()
            }
        }
        let refreshButton = CPBarButton(title: "Optimize") { [weak self] _ in
            Task { @MainActor in
                await FleetStore.shared.optimizeNow()
                self?.refreshRootTemplate()
            }
        }
        template.trailingNavigationBarButtons = [delayButton, refreshButton]
        return template
    }

    @MainActor
    private func buildSections() -> [CPListSection] {
        let store = FleetStore.shared
        let nodes = store.remainingNodes

        let items: [CPListItem] = nodes.enumerated().map { idx, node in
            let eta = TimeFormatterUtil.clockString(minutesFromMidnight: node.arrivalMin)
            let dur = store.durationFor(stopId: node.refId)
            let addr = store.addressFor(stopId: node.refId)
            let subtitle = "ETA \(eta) · \(dur)m · \(addr)"

            let icon = UIImage(systemName: idx == 0 ? "location.circle.fill" : "mappin.circle.fill")
            let item = CPListItem(text: "\(idx + 1). \(node.label)", detailText: subtitle, image: icon)
            item.accessoryType = .disclosureIndicator
            item.handler = { [weak self] _, completion in
                Task { @MainActor in
                    self?.presentStopDetail(node: node)
                    completion()
                }
            }
            return item
        }

        let wxPrefix = store.weather.map { "\(Int($0.temperatureC.rounded()))°C \($0.conditionLabel) · " } ?? ""
        let header = String(
            format: "%@%.1f km · $%.2f CRA",
            wxPrefix,
            store.trackedKm,
            store.totalReimbursementCad
        )
        return [CPListSection(items: items, header: header, sectionIndexTitle: nil)]
    }

    @MainActor
    private func presentStopDetail(node: RouteNode) {
        let store = FleetStore.shared
        let eta = TimeFormatterUtil.clockString(minutesFromMidnight: node.arrivalMin)
        let dur = store.durationFor(stopId: node.refId)
        let addr = store.addressFor(stopId: node.refId)

        let infoItems: [CPInformationItem] = [
            CPInformationItem(title: "Address", detail: addr.isEmpty ? "See map" : addr),
            CPInformationItem(title: "Arrival", detail: "\(eta) (\(dur) min visit)"),
            CPInformationItem(
                title: "Weather",
                detail: store.weather?.advisory ?? "Normal road conditions"
            )
        ]

        let navAction = CPTextButton(title: "Navigate", textStyle: .confirm) { _ in
            Task { @MainActor in
                FleetStore.shared.navigateInAppleMaps(to: node)
            }
        }

        let doneAction = CPTextButton(title: "Mark Done", textStyle: .normal) { [weak self] _ in
            Task { @MainActor in
                await FleetStore.shared.markStop(node.refId, status: "delivered")
                self?.interfaceController?.popTemplate(animated: true, completion: nil)
                self?.refreshRootTemplate()
            }
        }

        let cancelAction = CPTextButton(title: "Cancel", textStyle: .cancel) { [weak self] _ in
            Task { @MainActor in
                await FleetStore.shared.markStop(node.refId, status: "failed")
                self?.interfaceController?.popTemplate(animated: true, completion: nil)
                self?.refreshRootTemplate()
            }
        }

        let detailTemplate = CPInformationTemplate(
            title: node.label,
            layout: .leading,
            items: infoItems,
            actions: [navAction, doneAction, cancelAction]
        )

        interfaceController?.pushTemplate(detailTemplate, animated: true, completion: nil)
    }
}

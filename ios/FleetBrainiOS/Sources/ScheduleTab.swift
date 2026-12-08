import SwiftUI

/// Tab 2: Native iOS Schedule with Collapsing Large Title, Vertical Transit-Line Timeline,
/// Native Swipe Actions (Complete / Cancel / Delete), and Protected Lunch Break.
struct ScheduleTab: View {
    @ObservedObject var store: FleetStore
    @Binding var showAddVisit: Bool
    @Binding var showSetHome: Bool

    var body: some View {
        NavigationStack {
            List {
                // Tappable Home Starting Location Anchor Row
                Section {
                    Button {
                        showSetHome = true
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "house.fill")
                                .font(.subheadline)
                                .foregroundStyle(FBTheme.brandTint)
                                .frame(width: 34, height: 34)
                                .background(FBTheme.brandTint.opacity(0.14), in: Circle())

                            VStack(alignment: .leading, spacing: 2) {
                                HStack(spacing: 6) {
                                    Text("Home Start")
                                        .font(.headline)
                                        .foregroundStyle(.primary)
                                    Text("Edit")
                                        .font(.caption2.weight(.semibold))
                                        .foregroundStyle(FBTheme.brandTint)
                                        .padding(.horizontal, 7)
                                        .padding(.vertical, 2)
                                        .background(FBTheme.brandTint.opacity(0.14), in: Capsule())
                                }
                                Text(store.depot.address)
                                    .font(.footnote)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                            }

                            Spacer()

                            Text(
                                TimeFormatterUtil.clockString(
                                    minutesFromMidnight: Double(store.vehicle.shiftStartMin + store.delayOffsetMin)
                                )
                            )
                            .font(.subheadline.weight(.semibold).monospacedDigit())
                            .foregroundStyle(.secondary)
                        }
                        .padding(.vertical, 2)
                    }
                    .buttonStyle(.plain)
                }

                // Active Delay Banner (only appears when running late)
                if store.delayOffsetMin > 0 {
                    Section {
                        HStack {
                            Label("Schedule shifted +\(store.delayOffsetMin) min", systemImage: "clock.badge.exclamationmark")
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(FBTheme.caution)
                            Spacer()
                            Button("Reset") {
                                Task { await store.adjustDelay(deltaMin: 0) }
                            }
                            .font(.subheadline.weight(.semibold))
                        }
                    }
                }

                // Ordered Vertical Transit-Line Route
                if store.remainingNodes.isEmpty && store.stops.isEmpty {
                    Section {
                        ContentUnavailableView {
                            Label("No Visits Scheduled", systemImage: "calendar.badge.plus")
                        } description: {
                            Text("Add your stops using Apple Maps search. FleetBrain sequences the fastest route and protects your lunch break.")
                        } actions: {
                            Button {
                                showAddVisit = true
                            } label: {
                                Text("Add First Visit")
                                    .font(.headline)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 4)
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(FBTheme.brandTint)
                        }
                        .listRowBackground(Color.clear)
                    }
                } else {
                    Section {
                        ForEach(Array(store.remainingNodes.enumerated()), id: \.element.id) { idx, node in
                            // Protected Lunch Break Row Inserted Right at Noon Slot
                            if let lunchAt = store.activeRoute?.lunchBreakAtMin,
                               Int(node.arrivalMin.rounded()) == lunchAt {
                                HStack(spacing: 12) {
                                    Image(systemName: "fork.knife")
                                        .font(.caption.weight(.semibold))
                                        .foregroundStyle(FBTheme.brandTint)
                                        .frame(width: 28, height: 28)
                                        .background(FBTheme.brandTint.opacity(0.14), in: Circle())
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text("Lunch Break")
                                            .font(.subheadline.weight(.semibold))
                                        Text("30 min protected window")
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    Text(TimeFormatterUtil.clockString(minutesFromMidnight: Double(lunchAt)))
                                        .font(.footnote.weight(.medium).monospacedDigit())
                                        .foregroundStyle(.secondary)
                                }
                                .padding(.vertical, 4)
                            }

                            TimelineVisitRow(
                                index: idx + 1,
                                isFirst: idx == 0,
                                isLast: idx == store.remainingNodes.count - 1,
                                node: node,
                                address: store.addressFor(stopId: node.refId),
                                durationMin: store.durationFor(stopId: node.refId),
                                onNavigate: { store.navigateInAppleMaps(to: node) }
                            )
                            .swipeActions(edge: .leading, allowsFullSwipe: true) {
                                Button {
                                    Task { await store.markStop(node.refId, status: "delivered") }
                                } label: {
                                    Label("Done", systemImage: "checkmark.circle.fill")
                                }
                                .tint(FBTheme.brandTint)
                            }
                            .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                                Button(role: .destructive) {
                                    Task { await store.deleteStop(node.refId) }
                                } label: {
                                    Label("Delete", systemImage: "trash")
                                }

                                Button {
                                    Task { await store.markStop(node.refId, status: "failed") }
                                } label: {
                                    Label("Cancel", systemImage: "xmark.circle")
                                }
                                .tint(FBTheme.caution)
                            }
                        }
                    } header: {
                        HStack {
                            Text("Upcoming (\(store.remainingNodes.count))")
                            Spacer()
                            if let route = store.activeRoute {
                                Text(String(format: "%.1f km · %d min", route.totalDistanceKm, route.totalTimeMin))
                                    .font(.caption.monospacedDigit())
                            }
                        }
                    } footer: {
                        Text("Swipe right on any visit to mark completed, or swipe left to cancel and re-route the rest of your day.")
                    }

                    // Completed Visits History Section
                    let completed = store.stops.filter { $0.status == "delivered" }
                    if !completed.isEmpty {
                        Section("Completed (\(completed.count))") {
                            ForEach(completed) { stop in
                                HStack(spacing: 12) {
                                    Image(systemName: "checkmark.circle.fill")
                                        .foregroundStyle(FBTheme.brandTint)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(stop.customerName)
                                            .font(.subheadline.weight(.medium))
                                            .strikethrough()
                                            .foregroundStyle(.secondary)
                                        Text(stop.address)
                                            .font(.caption)
                                            .foregroundStyle(.tertiary)
                                            .lineLimit(1)
                                    }
                                    Spacer()
                                    Text("\(stop.serviceMin)m")
                                        .font(.caption.monospacedDigit())
                                        .foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("Schedule")
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    if !store.remainingNodes.isEmpty {
                        Menu {
                            Button {
                                Task { await store.adjustDelay(deltaMin: 15) }
                            } label: {
                                Label("Running +15m Late", systemImage: "clock.badge.exclamationmark")
                            }

                            Button {
                                Task { await store.optimizeNow() }
                            } label: {
                                Label("Re-Optimize Route", systemImage: "arrow.triangle.2.circlepath")
                            }

                            Toggle(
                                "30m Lunch Break",
                                isOn: Binding(
                                    get: { store.lunchBreakEnabled },
                                    set: { val in Task { await store.toggleLunchBreak(val) } }
                                )
                            )

                            Divider()

                            Button(role: .destructive) {
                                store.clearAllStops()
                            } label: {
                                Label("Clear All Visits", systemImage: "trash")
                            }
                        } label: {
                            Image(systemName: "ellipsis.circle")
                                .font(.body)
                        }
                    }
                }

                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        showAddVisit = true
                    } label: {
                        Image(systemName: "plus")
                            .font(.body.weight(.semibold))
                    }
                    .accessibilityLabel("Add visit")
                }
            }
        }
    }
}

private struct TimelineVisitRow: View {
    let index: Int
    let isFirst: Bool
    let isLast: Bool
    let node: RouteNode
    let address: String
    let durationMin: Int
    let onNavigate: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            // Vertical Transit Spine Column
            VStack(spacing: 0) {
                Rectangle()
                    .fill(isFirst ? Color.clear : Color(.separator))
                    .frame(width: 2, height: 6)

                ZStack {
                    Circle()
                        .fill(isFirst ? FBTheme.brandTint : Color(.tertiarySystemFill))
                        .frame(width: 28, height: 28)
                    Text("\(index)")
                        .font(.caption.weight(.bold).monospacedDigit())
                        .foregroundStyle(isFirst ? FBTheme.onBrand : .primary)
                }

                Rectangle()
                    .fill(isLast ? Color.clear : Color(.separator))
                    .frame(width: 2)
                    .frame(maxHeight: .infinity)
            }
            .frame(width: 28)

            // Visit Content
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline) {
                    Text(node.label)
                        .font(.headline)
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    if node.lateMin > 0.5 {
                        Text("+\(Int(node.lateMin))m late")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(FBTheme.critical)
                    }
                    Spacer()
                    Text(TimeFormatterUtil.clockString(minutesFromMidnight: node.arrivalMin))
                        .font(.subheadline.weight(.semibold).monospacedDigit())
                        .foregroundStyle(isFirst ? FBTheme.brandTint : .primary)
                }

                Text(address)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)

                HStack(spacing: 10) {
                    Text(
                        "\(durationMin) min · until \(TimeFormatterUtil.clockString(minutesFromMidnight: node.departureMin))"
                    )
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(.secondary)

                    if node.distanceFromPrevKm > 0.1 {
                        Text(String(format: "· %.1f km drive", node.distanceFromPrevKm))
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(.tertiary)
                    }
                }
            }

            // 44x44 Navigate Button
            Button(action: onNavigate) {
                Image(systemName: "arrow.triangle.turn.up.right.diamond.fill")
                    .font(.title3)
                    .foregroundStyle(FBTheme.brandTint)
                    .frame(width: 44, height: 44)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Navigate to \(node.label)")
        }
        .padding(.vertical, 4)
    }
}

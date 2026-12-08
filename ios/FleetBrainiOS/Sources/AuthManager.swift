import Foundation
import Security
import Combine

struct AuthenticatedUserInfo: Codable, Equatable {
    let id: String
    let email: String
    let name: String
}

/// Production-grade iOS Auth Manager backed by AWS Amplify Gen 3 Better Auth (`https://fleetbrain.amplify.app/api/auth/*`)
/// and encrypted Apple Keychain storage (`Security.framework`).
@MainActor
final class AuthManager: ObservableObject {
    static let shared = AuthManager()

    @Published var user: AuthenticatedUserInfo?
    @Published var isCheckingSession = true
    @Published var isSubmitting = false
    @Published var errorMessage: String?

    private(set) var authToken: String?

    var isAuthenticated: Bool {
        user != nil && authToken != nil
    }

    private let keychainService = "com.rohanbhanot.fleetbrain.auth"
    private let tokenAccount = "session_bearer_token"
    private let userAccount = "session_user_json"

    private init() {
        self.authToken = readKeychain(account: tokenAccount)
        if let userJson = readKeychain(account: userAccount),
           let data = userJson.data(using: .utf8),
           let savedUser = try? JSONDecoder().decode(AuthenticatedUserInfo.self, from: data) {
            self.user = savedUser
        }
    }

    func verifySessionOnLaunch(apiBaseURL: String) async {
        isCheckingSession = true
        defer { isCheckingSession = false }

        guard let token = authToken, !token.isEmpty,
              let url = URL(string: "\(apiBaseURL)/api/auth/session") else {
            user = nil
            return
        }

        var req = URLRequest(url: url)
        req.httpMethod = "GET"
        req.timeoutInterval = 5
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        struct SessionResp: Decodable {
            let authenticated: Bool
            let user: AuthenticatedUserInfo?
        }

        do {
            let (data, resp) = try await URLSession.shared.data(for: req)
            if let http = resp as? HTTPURLResponse, http.statusCode == 200,
               let decoded = try? JSONDecoder().decode(SessionResp.self, from: data) {
                if decoded.authenticated, let u = decoded.user {
                    self.user = u
                    saveUser(u)
                } else {
                    clearSession()
                }
            }
        } catch {
            // Offline tolerance: keep cached Keychain session if network is temporarily unreachable
        }
    }

    func signIn(email: String, password: String, apiBaseURL: String) async -> Bool {
        await authenticate(
            endpoint: "\(apiBaseURL)/api/auth/sign-in",
            payload: ["email": email.trimmingCharacters(in: .whitespacesAndNewlines), "password": password]
        )
    }

    func signUp(name: String, email: String, password: String, apiBaseURL: String) async -> Bool {
        await authenticate(
            endpoint: "\(apiBaseURL)/api/auth/sign-up",
            payload: [
                "name": name.trimmingCharacters(in: .whitespacesAndNewlines),
                "email": email.trimmingCharacters(in: .whitespacesAndNewlines),
                "password": password
            ]
        )
    }

    func signOut(apiBaseURL: String) async {
        if let token = authToken, let url = URL(string: "\(apiBaseURL)/api/auth/sign-out") {
            var req = URLRequest(url: url)
            req.httpMethod = "POST"
            req.timeoutInterval = 4
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            _ = try? await URLSession.shared.data(for: req)
        }
        clearSession()
    }

    private func authenticate(endpoint: String, payload: [String: String]) async -> Bool {
        errorMessage = nil
        isSubmitting = true
        defer { isSubmitting = false }

        guard let url = URL(string: endpoint) else {
            errorMessage = "Invalid server URL."
            return false
        }

        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 10
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: payload)

        struct AuthResp: Decodable {
            let ok: Bool?
            let user: AuthenticatedUserInfo?
            let token: String?
            let error: String?
        }

        do {
            let (data, resp) = try await URLSession.shared.data(for: req)
            let decoded = try? JSONDecoder().decode(AuthResp.self, from: data)
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0

            if status == 200, let u = decoded?.user, let token = decoded?.token, !token.isEmpty {
                self.authToken = token
                self.user = u
                saveKeychain(value: token, account: tokenAccount)
                saveUser(u)
                return true
            } else {
                errorMessage = decoded?.error ?? "Sign-in failed (HTTP \(status))."
                return false
            }
        } catch {
            errorMessage = "Could not reach FleetBrain server. Check your internet connection."
            return false
        }
    }

    private func clearSession() {
        authToken = nil
        user = nil
        deleteKeychain(account: tokenAccount)
        deleteKeychain(account: userAccount)
    }

    private func saveUser(_ u: AuthenticatedUserInfo) {
        if let data = try? JSONEncoder().encode(u), let str = String(data: data, encoding: .utf8) {
            saveKeychain(value: str, account: userAccount)
        }
    }

    // MARK: - Apple Keychain Helpers

    private func saveKeychain(value: String, account: String) {
        guard let data = value.data(using: .utf8) else { return }
        deleteKeychain(account: account)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: account,
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        SecItemAdd(query as CFDictionary, nil)
    }

    private func readKeychain(account: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    private func deleteKeychain(account: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: account
        ]
        SecItemDelete(query as CFDictionary)
    }
}

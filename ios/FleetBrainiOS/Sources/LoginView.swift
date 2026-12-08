import SwiftUI

/// Native iOS Sign-In & Create Account Screen backed by AWS Amplify Gen 3 Better Auth.
struct LoginView: View {
    @ObservedObject var auth: AuthManager
    @ObservedObject var store: FleetStore

    @State private var isSignUp = false
    @State private var name = ""
    @State private var email = ""
    @State private var password = ""

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 24) {
                    // Brand Mark
                    VStack(spacing: 12) {
                        ZStack {
                            RoundedRectangle(cornerRadius: 22, style: .continuous)
                                .fill(FBTheme.brandTint)
                                .frame(width: 76, height: 76)
                                .shadow(color: FBTheme.brandTint.opacity(0.28), radius: 14, y: 6)
                            Image(systemName: "brain.head.profile")
                                .font(.system(size: 34, weight: .semibold))
                                .foregroundStyle(FBTheme.onBrand)
                        }

                        VStack(spacing: 4) {
                            Text("FleetBrain")
                                .font(.largeTitle.weight(.bold))
                            Text("Protected Route & Visit Intelligence")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .padding(.top, 36)

                    // Mode Switcher
                    Picker("Account Mode", selection: $isSignUp) {
                        Text("Sign In").tag(false)
                        Text("Create Account").tag(true)
                    }
                    .pickerStyle(.segmented)
                    .onChange(of: isSignUp) { _, _ in
                        auth.errorMessage = nil
                    }

                    // Form Card
                    VStack(spacing: 14) {
                        if isSignUp {
                            VStack(alignment: .leading, spacing: 6) {
                                Text("Full Name")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(.secondary)
                                TextField("Your name", text: $name)
                                    .textContentType(.name)
                                    .padding(14)
                                    .background(Color(.tertiarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            }
                        }

                        VStack(alignment: .leading, spacing: 6) {
                            Text("Email")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.secondary)
                            TextField("you@example.com", text: $email)
                                .textContentType(.emailAddress)
                                .keyboardType(.emailAddress)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .padding(14)
                                .background(Color(.tertiarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        }

                        VStack(alignment: .leading, spacing: 6) {
                            Text("Password")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.secondary)
                            SecureField("Minimum 8 characters", text: $password)
                                .textContentType(isSignUp ? .newPassword : .password)
                                .padding(14)
                                .background(Color(.tertiarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        }

                        if let err = auth.errorMessage {
                            HStack(spacing: 8) {
                                Image(systemName: "exclamationmark.circle.fill")
                                    .foregroundStyle(FBTheme.critical)
                                Text(err)
                                    .font(.footnote.weight(.medium))
                                    .foregroundStyle(FBTheme.critical)
                                Spacer()
                            }
                            .padding(12)
                            .background(FBTheme.critical.opacity(0.10), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        }

                        Button {
                            Task {
                                let ok: Bool
                                if isSignUp {
                                    ok = await auth.signUp(name: name, email: email, password: password, apiBaseURL: store.apiBaseURL)
                                } else {
                                    ok = await auth.signIn(email: email, password: password, apiBaseURL: store.apiBaseURL)
                                }
                                if ok {
                                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                                    await store.bootstrap()
                                }
                            }
                        } label: {
                            HStack(spacing: 8) {
                                if auth.isSubmitting {
                                    ProgressView()
                                        .tint(FBTheme.onBrand)
                                } else {
                                    Image(systemName: "lock.shield.fill")
                                }
                                Text(auth.isSubmitting ? "Signing in..." : (isSignUp ? "Create Protected Account" : "Sign In"))
                                    .font(.headline)
                            }
                            .foregroundStyle(FBTheme.onBrand)
                            .frame(maxWidth: .infinity, minHeight: 50)
                            .background(FBTheme.brandTint, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .disabled(auth.isSubmitting || email.isEmpty || password.count < 8)
                        .opacity((email.isEmpty || password.count < 8) ? 0.55 : 1.0)
                        .padding(.top, 4)
                    }
                    .padding(18)
                    .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 20, style: .continuous))

                    HStack(spacing: 6) {
                        Image(systemName: "checkmark.shield.fill")
                            .foregroundStyle(FBTheme.brandTint)
                        Text("Protected by AWS Amplify Gen 3 · Keychain Encrypted")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.top, 4)
                }
                .padding(.horizontal, 20)
                .padding(.bottom, 32)
            }
            .background(Color(.systemGroupedBackground))
        }
    }
}

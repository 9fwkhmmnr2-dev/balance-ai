"use client";

import AuthGuard from "../../components/auth-guard";
import OnboardingGate from "../../components/onboarding-gate";
import MobileMenu from "../../components/mobile-menu";
import NotificationsCenter from "../../components/notifications-center";

export default function NotificationsPage() {
  return <AuthGuard><OnboardingGate><div style={{ minHeight: "100vh" }}><MobileMenu /><NotificationsCenter /></div></OnboardingGate></AuthGuard>;
}

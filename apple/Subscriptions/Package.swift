// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "EvenrotaSubscriptions",
    platforms: [.iOS("26.5")],
    products: [.library(name: "EvenrotaSubscriptions", targets: ["EvenrotaSubscriptions"])],
    targets: [
        .target(name: "EvenrotaSubscriptions"),
        .testTarget(name: "EvenrotaSubscriptionsTests", dependencies: ["EvenrotaSubscriptions"])
    ]
)

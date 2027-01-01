module.exports = {
  appId: "com.erroldee.poe2planner",
  productName: "POE2Planner",
  electronVersion: require("./package.json").devDependencies.electron,
  directories: {
    app: "dist/release-app",
    output: "release",
    buildResources: "assets/desktop"
  },
  asar: true,
  npmRebuild: false,
  files: ["dist/**/*", "assets/desktop/*.png", "package.json", "!**/*.map", "!node_modules/**/*"],
  artifactName: "POE2Planner-${version}-${os}-${arch}.${ext}",
  win: {
    icon: "assets/desktop/icon.png",
    target: [
      { target: "nsis", arch: ["x64"] },
      { target: "portable", arch: ["x64"] }
    ]
  },
  nsis: {
    artifactName: "POE2Planner-${version}-windows-${arch}-setup.${ext}"
  },
  portable: {
    artifactName: "POE2Planner-${version}-windows-${arch}-portable.${ext}"
  },
  mac: {
    icon: "assets/desktop/icon.png",
    category: "public.app-category.utilities",
    identity: "-",
    notarize: false,
    target: [{ target: "dmg", arch: ["x64", "arm64"] }]
  },
  linux: {
    icon: "assets/desktop/icon.png",
    category: "Utility",
    executableName: "poe2-planner",
    syncDesktopName: true,
    target: [{ target: "AppImage", arch: ["x64"] }]
  }
};

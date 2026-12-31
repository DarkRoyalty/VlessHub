const { withAppBuildGradle } = require('@expo/config-plugins');

module.exports = function withXrayAar(config) {
  return withAppBuildGradle(config, (mod) => {
    const newline = String.fromCharCode(10);
    const dependency = "    implementation files('libs/xraybridge.aar')" + newline;
    if (!mod.modResults.contents.includes("libs/xraybridge.aar")) {
      const marker = 'dependencies {';
      const index = mod.modResults.contents.indexOf(marker);
      if (index < 0) {
        throw new Error('VlessHub: could not find app dependencies block for Xray AAR');
      }
      const insertAt = index + marker.length;
      mod.modResults.contents =
        mod.modResults.contents.slice(0, insertAt) +
        newline + dependency +
        mod.modResults.contents.slice(insertAt);
    }
    return mod;
  });
};

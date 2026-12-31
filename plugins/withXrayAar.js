const { withAppBuildGradle } = require('@expo/config-plugins');

module.exports = function withXrayAar(config) {
  return withAppBuildGradle(config, (mod) => {
    const dependency = "    implementation files('libs/xraybridge.aar')\n";
    if (!mod.modResults.contents.includes("libs/xraybridge.aar")) {
      const match = mod.modResults.contents.match(/dependencies\\s*\\{/);
      if (!match) {
        throw new Error('VlessHub: could not find app dependencies block for Xray AAR');
      }
      mod.modResults.contents = mod.modResults.contents.replace(
        match[0],
        match[0] + "\n" + dependency
      );
    }
    return mod;
  });
};

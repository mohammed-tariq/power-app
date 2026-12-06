/**
 * Ensures Android Gradle can resolve plugins and buildscript deps from public repos.
 * Applied on every `expo prebuild` / EAS (survives regenerated android/).
 */
const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs/promises');
const path = require('path');

module.exports = function withAndroidGradlePublicRepos(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const root = cfg.modRequest.platformProjectRoot;

      const settingsPath = path.join(root, 'settings.gradle');
      let settings = await fs.readFile(settingsPath, 'utf8');
      if (!settings.includes('gradlePluginPortal()')) {
        settings = settings.replace(
          'pluginManagement {\n',
          `pluginManagement {\n  repositories {\n    google()\n    mavenCentral()\n    gradlePluginPortal()\n  }\n`,
        );
        await fs.writeFile(settingsPath, settings);
      }

      const buildPath = path.join(root, 'build.gradle');
      let build = await fs.readFile(buildPath, 'utf8');
      if (!build.includes('gradlePluginPortal()')) {
        build = build.replace(
          /repositories \{\s*\n\s*google\(\)\s*\n\s*mavenCentral\(\)\s*\n\s*\}/m,
          `repositories {\n    google()\n    mavenCentral()\n    gradlePluginPortal()\n  }`,
        );
        await fs.writeFile(buildPath, build);
      }

      return cfg;
    },
  ]);
};

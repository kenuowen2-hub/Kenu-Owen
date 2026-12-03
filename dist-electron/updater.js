"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveUpdateFeedConfig = resolveUpdateFeedConfig;
exports.checkDesktopUpdates = checkDesktopUpdates;
/**
 * Resolves and validates DARS_UPDATE_FEED_URL for electron-updater's generic provider
 * (expects latest.yml + NSIS installer .exe served over HTTPS).
 */
function resolveUpdateFeedConfig(rawFeedUrl = process.env.DARS_UPDATE_FEED_URL) {
    const trimmed = (rawFeedUrl ?? '').trim().replace(/\/+$/, '');
    if (!trimmed) {
        return {
            configured: false,
            provider: 'generic',
            url: null,
            reason: 'DARS_UPDATE_FEED_URL is not configured because the desktop release feed server has not been deployed yet.',
        };
    }
    if (/^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.includes('\\')) {
        return {
            configured: false,
            provider: 'generic',
            url: null,
            reason: 'DARS_UPDATE_FEED_URL must be an HTTPS release feed URL, not a local filesystem path.',
        };
    }
    try {
        const parsed = new URL(trimmed);
        const isHttps = parsed.protocol === 'https:';
        const isLocalHttp = parsed.protocol === 'http:' &&
            (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
        if (!isHttps && !isLocalHttp) {
            return {
                configured: false,
                provider: 'generic',
                url: null,
                reason: 'DARS_UPDATE_FEED_URL must use HTTPS (or http://localhost for local testing).',
            };
        }
        return {
            configured: true,
            provider: 'generic',
            url: parsed.toString().replace(/\/+$/, ''),
        };
    }
    catch {
        return {
            configured: false,
            provider: 'generic',
            url: null,
            reason: 'DARS_UPDATE_FEED_URL is not a valid URL.',
        };
    }
}
async function checkDesktopUpdates(currentVersion, envFeedUrl = process.env.DARS_UPDATE_FEED_URL) {
    const feed = resolveUpdateFeedConfig(envFeedUrl);
    if (!feed.configured || !feed.url) {
        return {
            currentVersion,
            channel: 'stable',
            status: 'idle',
            message: feed.reason,
        };
    }
    try {
        // electron-updater is packaged during Windows installer build; handle gracefully if running unpacked
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { autoUpdater } = require('electron-updater');
        autoUpdater.autoDownload = false;
        autoUpdater.setFeedURL({ provider: 'generic', url: feed.url });
        const res = await autoUpdater.checkForUpdates();
        const nextVersion = res?.updateInfo?.version;
        if (nextVersion && nextVersion !== currentVersion) {
            return {
                currentVersion,
                channel: 'stable',
                status: 'available',
                availableVersion: nextVersion,
                message: `Version ${nextVersion} is available for verified installation.`,
            };
        }
        return {
            currentVersion,
            channel: 'stable',
            status: 'not-available',
            message: 'Application is on the latest verified release.',
        };
    }
    catch (err) {
        return {
            currentVersion,
            channel: 'stable',
            status: 'error',
            message: err instanceof Error
                ? `Update check failed against ${feed.url}: ${err.message}`
                : 'Update check failed.',
        };
    }
}

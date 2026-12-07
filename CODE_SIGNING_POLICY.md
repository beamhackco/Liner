# Code signing policy

Windows releases of Liner are signed through SignPath's free programme for open-source projects:

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

Signing starts once SignPath approves the project. Until then, release installers are unsigned, and the release notes say so.

## What gets signed

Only the Windows installer (`Liner_<version>_x64-setup.exe`) built by the [Release workflow](.github/workflows/release.yml) from a version tag in this repository. Every signed file comes straight from the source code in this repository, built on GitHub-hosted runners. Nothing built on a personal computer is ever signed.

## Team roles

| Role | Who |
| --- | --- |
| Committers and reviewers | [beamhackco](https://github.com/beamhackco) |
| Approvers (approve each signing request) | [beamhackco](https://github.com/beamhackco) |

Everyone with one of these roles uses two-factor authentication on GitHub and SignPath.

## Privacy

Liner sends nothing about you to anyone, with one exception that it needs in order to work:

- **Lyrics lookup:** for the song that's playing, Liner sends its title, artist, album and length to [LRCLIB](https://lrclib.net) to find synced lyrics. It skips this when your own `.lrc` file for the song is in the lyrics folder.

Liner has no accounts, analytics or telemetry. Settings and lyrics stay on your computer in `%APPDATA%\Liner`.

Liner draws its window with Microsoft Edge WebView2, a part of Windows that follows [Microsoft's privacy statement](https://privacy.microsoft.com/privacystatement).

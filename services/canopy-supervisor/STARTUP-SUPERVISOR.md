# Cross-platform supervisor startup

The existing Guardian owns child-process health probes and bounded exponential restart backoff. This slice adds a Linux user-service template and a portable shell launcher; Windows continues to use the existing current-user Scheduled Task installer and PowerShell launcher.

## Linux (systemd user service)

Assumes the repository is checked out at `~/HeavenzFire` and Node.js is already installed. No model is downloaded and no credential is generated or required by this template.

```sh
mkdir -p ~/.config/systemd/user
cp services/canopy-supervisor/systemd/heavenzfire-guardian.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now heavenzfire-guardian.service
node services/canopy-supervisor/healthcheck.cjs --wait
```

The launcher uses `HF_CANOPY_NAMESPACE=default` unless overridden. The default state layout preserves the existing `$XDG_STATE_HOME/heavenzfire/canopy` directory; non-default namespaces use `canopy/<namespace>`. Rootkeeper state is namespaced separately. State directories are created with mode 0700. The unit restarts on failure and caps repeated start attempts; Guardian applies bounded exponential backoff to managed children.

Override the namespace without editing the unit by adding a systemd drop-in with `Environment=HF_CANOPY_NAMESPACE=staging`. Namespace values are limited to 48 safe filename characters.

## Windows (current-user Scheduled Task)

From PowerShell at the repository root:

```powershell
.\services\canopy-supervisor\start-canopy-stack.ps1
.\services\canopy-supervisor\install-canopy-task.ps1
```

The existing task template runs at user logon and performs periodic recovery checks with a limited interactive principal. Remove it with `remove-canopy-task.ps1`. The default namespace preserves the existing LocalAppData state paths. Pass `-Namespace staging` to both scripts to isolate another state namespace; the installer persists that choice in the scheduled task action.

## Health and verification

```sh
node services/canopy-supervisor/healthcheck.cjs --wait
node --test services/canopy-supervisor/supervisor-startup.test.cjs services/canopy-supervisor/guardian.test.cjs
bash -n services/canopy-supervisor/start-canopy-stack.sh
```

Health probes accept only plain HTTP loopback endpoints and require both `ok=true` and `healthy=true`. The healthcheck emits status only; it does not dump environment variables or response bodies. The templates contain no secrets. Keep production credentials in the platform's protected secret store and pass only service-specific values to Guardian when separately configured.

This is startup/supervision infrastructure only. It does not prove the production `launch-10k.cjs` SIGKILL/restart gate.

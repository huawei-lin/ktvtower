using Workerd = import "/workerd/workerd.capnp";

# Exercise fetch in the deployed runtime, routing all external traffic to a fixture.
const config :Workerd.Config = (
  services = [
    (name = "host", worker = (
      compatibilityDate = "2025-09-01",
      globalOutbound = "siteverify",
      modules = [
        (name = "test/host-access-runtime.mjs", esModule = embed "host-access-runtime.mjs"),
        (name = "backend/host-access.js", esModule = embed "../backend/host-access.js"),
        (name = "shared/limits.js", esModule = embed "../shared/limits.js")
      ]
    )),
    (name = "siteverify", worker = (
      compatibilityDate = "2025-09-01",
      modules = [(name = "siteverify.mjs", esModule = embed "siteverify.mjs")]
    ))
  ]
);

------------------------------ MODULE AdminGate ------------------------------
CONSTANT Broken
VARIABLES settings, demo, endpoint, credential, intent, mode, status,
          challenge, cached, changed, published, exposed

Endpoints == {"admin-read", "admin-write", "household-write", "display-read", "display-write", "google-grant"}
Writes == {"admin-write", "household-write", "display-write", "google-grant"}
Intents == {"valid", "missing-header", "bad-header", "foreign-site", "foreign-origin"}

Mode(s, d) ==
  CASE s = "valid" -> "protected"
    [] s = "bad" -> IF Broken = "bad-config" THEN "demo" ELSE "misconfigured"
    [] OTHER -> IF d THEN "demo" ELSE "disabled"

OpenHousehold(m, e) ==
  /\ e = "household-write"
  /\ m \in {"disabled", "demo"}
  /\ (Broken # "close-disabled" \/ m = "demo")

Admission(m, e, c, i) ==
  CASE OpenHousehold(m, e) -> "admitted"
    [] m \in {"disabled", "misconfigured"} -> "forbidden"
    [] e = "google-grant" /\ m = "demo" /\ Broken # "open-google" -> "forbidden"
    [] m = "protected" /\ c # "right" /\ Broken # "skip-credentials" -> "required"
    [] e \in Writes /\ i # "valid" /\ Broken # "skip-intent" -> "forbidden"
    [] OTHER -> "admitted"

Init ==
  /\ settings = "absent" /\ demo = FALSE
  /\ endpoint = "admin-read" /\ credential = "none" /\ intent = "valid"
  /\ mode = "disabled" /\ status = "forbidden" /\ challenge = FALSE
  /\ cached = FALSE /\ changed = FALSE /\ published = FALSE /\ exposed = FALSE

Request(s, d, e, c, i) ==
  /\ settings' = s /\ demo' = d /\ endpoint' = e /\ credential' = c /\ intent' = i
  /\ mode' = Mode(s, d)
  /\ status' = Admission(mode', e, c, i)
  /\ challenge' = (mode' = "protected" /\ c # "right" /\
                      (e = "admin-read" \/ Broken = "challenge-all"))
  /\ cached' = (Broken = "cache-denial" /\ status' # "admitted")
  /\ changed' = (status' = "admitted" /\ e \in Writes)
  /\ published' = changed'
  /\ exposed' = FALSE

Next ==
  \E s \in {"absent", "valid", "bad"}, d \in BOOLEAN, e \in Endpoints,
     c \in {"none", "wrong", "right"}, i \in Intents : Request(s, d, e, c, i)

ProtectedCredentials ==
  /\ (settings = "valid" => mode = "protected")
  /\ (mode = "protected" /\ credential # "right" => status = "required")

MisconfiguredDenies ==
  settings = "bad" => mode = "misconfigured" /\ status = "forbidden"

OpenModes ==
  /\ (settings = "absent" => mode = (IF demo THEN "demo" ELSE "disabled"))
  /\ (mode = "disabled" /\ settings = "absent" =>
       IF endpoint = "household-write" THEN status = "admitted" ELSE status = "forbidden")
  /\ (mode = "demo" /\ settings = "absent" /\ endpoint # "google-grant" /\ (intent = "valid" \/ endpoint \notin Writes)
      => status = "admitted")

GoogleProtectedOnly ==
  endpoint = "google-grant" /\ mode # "protected" => status = "forbidden"

DeliberateWrites ==
  /\ settings # "bad"
  /\ endpoint \in Writes /\ intent # "valid"
  /\ ((mode = "protected" /\ credential = "right") \/
      (mode = "demo" /\ endpoint # "household-write"))
  => status = "forbidden"

AdminReadChallenge ==
  challenge = (mode = "protected" /\ credential # "right" /\ endpoint = "admin-read")

PrivateDenials ==
  /\ ~cached /\ ~exposed
  /\ (status # "admitted" => ~changed /\ ~published)
=============================================================================

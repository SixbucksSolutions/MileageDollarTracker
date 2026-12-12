# Compares an Access application or policy, as Cloudflare's API returns it, with the settings that
# provision.yml PUTs, and prints the names of the settings that differ, joined by ", ", or an empty
# line when none does.
#
# RFC 2119 keywords; the capitals are load-bearing.
#
# Usage: jq -r --argjson want "$body" -f scripts/access-settings-diff.jq <<< "$stored"
#
# Only the settings named in $want are compared, so an id, a timestamp, an AUD tag or a field the
# workflow does not set never counts as a difference. Each setting is normalised the same way on
# both sides, for what Cloudflare fills in or reorders:
#   - destinations are compared as a set of {type, uri, overrides}, so a second hostname is one
#     more element and the order Cloudflare returns them in does not matter. A missing overrides
#     list counts as empty, and the workflow sends none, so an override added by hand, such as a
#     public path_pattern that bypasses Access on part of a hostname, counts as a difference;
#   - allowed_idps are compared as a set;
#   - An application's policies are compared as {id, precedence}, ordered by precedence;
#   - A policy's include, exclude and require rules are compared as sets, with an email in a rule
#     in lower case, and a missing list counts as empty;
#   - auto_redirect_to_identity defaults to false and app_launcher_visible to true when absent.
#     The default is applied only to null, not with jq's "//", which would also replace a false.
#
# It MUST print only setting names, never a value, because a policy's include holds the allowed
# email. The caller MUST discard jq's stderr, because an error message from jq can quote its input.

def lower_emails:
  walk(if type == "object" and (.email | type) == "string" then .email |= ascii_downcase else . end);

def normal($key):
  if $key == "destinations" then
    [(. // [])[] | {type, uri, overrides: ((.overrides // []) | sort)}] | unique
  elif $key == "allowed_idps" then (. // []) | unique
  elif $key == "policies" then [(. // [])[] | {id, precedence}] | sort_by(.precedence, .id)
  elif $key == "include" or $key == "exclude" or $key == "require" then
    [(. // [])[] | lower_emails] | unique
  elif $key == "auto_redirect_to_identity" then if . == null then false else . end
  elif $key == "app_launcher_visible" then if . == null then true else . end
  else .
  end;

. as $have
| [$want | keys_unsorted[] | . as $key | select(($have[$key] | normal($key)) != ($want[$key] | normal($key)))]
| join(", ")

// Portable, synchronous JSON and SHA-256 utilities. No DOM, IO, eval or remote refs.
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const jsonObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
function unicode(value) {
  for (let i = 0; i < value.length; i += 1) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) throw new Error("JSON에 단독 surrogate가 있습니다.");
    } else if (unit >= 0xdc00 && unit <= 0xdfff) throw new Error("JSON에 단독 surrogate가 있습니다.");
  }
  return value;
}
export function canonicalJson(value) {
  const seen = new Set();
  function encode(item) {
    if (item === null || typeof item === "boolean") return JSON.stringify(item);
    if (typeof item === "string") return JSON.stringify(unicode(item));
    if (typeof item === "number") {
      if (!Number.isFinite(item)) throw new Error("유한한 JSON 숫자가 필요합니다.");
      return JSON.stringify(item);
    }
    if (!item || typeof item !== "object" || Object.prototype.toString.call(item) !== (Array.isArray(item) ? "[object Array]" : "[object Object]")) throw new Error("JSON 값만 사용할 수 있습니다.");
    if (seen.has(item)) throw new Error("순환 JSON은 사용할 수 없습니다.");
    seen.add(item);
    const encoded = Array.isArray(item)
      ? "[" + Array.from(item, encode).join(",") + "]"
      : "{" + Object.keys(item).sort().map(key => JSON.stringify(unicode(key)) + ":" + encode(item[key])).join(",") + "}";
    seen.delete(item);
    return encoded;
  }
  return encode(value);
}
function utf8(text) {
  unicode(text);
  const bytes = [];
  for (const character of text) {
    const code = character.codePointAt(0);
    if (code < 128) bytes.push(code);
    else if (code < 2048) bytes.push(192 | (code >>> 6), 128 | (code & 63));
    else if (code < 65536) bytes.push(224 | (code >>> 12), 128 | ((code >>> 6) & 63), 128 | (code & 63));
    else bytes.push(240 | (code >>> 18), 128 | ((code >>> 12) & 63), 128 | ((code >>> 6) & 63), 128 | (code & 63));
  }
  return bytes;
}
export const utf8Size = text => utf8(text).length;
const SHA_K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
const rotate = (value, bits) => (value >>> bits) | (value << (32 - bits));
export function sha256Text(text) {
  const data = utf8(text), length = data.length;
  data.push(128);
  while (data.length % 64 !== 56) data.push(0);
  const high = Math.floor(length / 0x20000000), low = (length * 8) >>> 0;
  for (let shift = 24; shift >= 0; shift -= 8) data.push((high >>> shift) & 255);
  for (let shift = 24; shift >= 0; shift -= 8) data.push((low >>> shift) & 255);
  const hash = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  for (let offset = 0; offset < data.length; offset += 64) {
    const words = new Array(64);
    for (let i = 0; i < 16; i += 1) words[i] = (data[offset + i * 4] << 24) | (data[offset + i * 4 + 1] << 16) | (data[offset + i * 4 + 2] << 8) | data[offset + i * 4 + 3];
    for (let i = 16; i < 64; i += 1) {
      const a = words[i - 15], b = words[i - 2];
      words[i] = (words[i - 16] + (rotate(a, 7) ^ rotate(a, 18) ^ (a >>> 3)) + words[i - 7] + (rotate(b, 17) ^ rotate(b, 19) ^ (b >>> 10))) | 0;
    }
    let [a,b,c,d,e,f,g,h] = hash;
    for (let i = 0; i < 64; i += 1) {
      const one = (h + (rotate(e,6) ^ rotate(e,11) ^ rotate(e,25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + words[i]) | 0;
      const two = ((rotate(a,2) ^ rotate(a,13) ^ rotate(a,22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h=g; g=f; f=e; e=(d+one)|0; d=c; c=b; b=a; a=(one+two)|0;
    }
    [a,b,c,d,e,f,g,h].forEach((word, i) => { hash[i] = (hash[i] + word) | 0; });
  }
  return hash.map(word => (word >>> 0).toString(16).padStart(8, "0")).join("");
}
export const digest = value => sha256Text(canonicalJson(value));
export function pointerGet(value, pointer) {
  if (pointer === "") return value;
  if (typeof pointer !== "string" || !pointer.startsWith("/")) throw new Error("유효한 JSON Pointer가 필요합니다.");
  return pointer.slice(1).split("/").reduce((current, part) => {
    const key = part.replace(/~1/g, "/").replace(/~0/g, "~");
    if (!current || typeof current !== "object" || !own(current, key)) return undefined;
    return current[key];
  }, value);
}
export function pointerSet(value, pointer, replacement) {
  if (pointer === "") return structuredClone(replacement);
  if (typeof pointer !== "string" || !pointer.startsWith("/")) throw new Error("유효한 JSON Pointer가 필요합니다.");
  const parts = pointer.slice(1).split("/").map(part => part.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (parts.some(key => ["__proto__", "prototype", "constructor"].includes(key))) throw new Error("이 입력 경로는 허용되지 않습니다.");
  let current = value;
  parts.forEach((key, index) => {
    if (!jsonObject(current) && !Array.isArray(current)) throw new Error("입력 바인딩의 상위 값은 객체여야 합니다.");
    if (index === parts.length - 1) current[key] = structuredClone(replacement);
    else { if (!own(current, key)) current[key] = {}; current = current[key]; }
  });
  return value;
}

// Immutable local registry; supplied review contracts use this supported JSON Schema subset.
// Unknown schemas/keywords fail closed. No user-provided schema code is evaluated.
const SCHEMAS = {
  "urn:flowline:schema:review-input:1": {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "$id": "urn:flowline:schema:review-input:1",
    "title": "Embedded C/C++ review input v1",
    "type": "object",
    "properties": {
      "schemaVersion": {
        "const": 1
      },
      "simulation": {
        "type": "boolean"
      },
      "source": {
        "type": "object",
        "properties": {
          "repository": {
            "type": "string",
            "minLength": 1
          },
          "revisionKind": {
            "enum": [
              "git",
              "fixture"
            ]
          },
          "revision": {
            "type": "string",
            "minLength": 1
          },
          "gitCommit": {
            "anyOf": [
              {
                "type": "string",
                "pattern": "^[a-f0-9]{40,64}$"
              },
              {
                "type": "null"
              }
            ]
          },
          "dirty": {
            "type": "boolean"
          },
          "manifest": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "path": {
                  "type": "string",
                  "minLength": 1
                },
                "artifactId": {
                  "type": "string",
                  "minLength": 1
                },
                "sha256": {
                  "type": "string",
                  "pattern": "^[a-f0-9]{64}$"
                }
              },
              "required": [
                "path",
                "artifactId",
                "sha256"
              ],
              "additionalProperties": false
            },
            "minItems": 1
          }
        },
        "required": [
          "repository",
          "revisionKind",
          "revision",
          "gitCommit",
          "dirty",
          "manifest"
        ],
        "additionalProperties": false,
        "allOf": [
          {
            "if": {
              "properties": {
                "revisionKind": {
                  "const": "git"
                }
              },
              "required": [
                "revisionKind"
              ]
            },
            "then": {
              "properties": {
                "gitCommit": {
                  "type": "string",
                  "pattern": "^(?:[a-f0-9]{40}|[a-f0-9]{64})$"
                }
              }
            }
          }
        ]
      },
      "requirementsArtifactId": {
        "type": "string",
        "minLength": 1
      },
      "designArtifactId": {
        "type": "string",
        "minLength": 1
      },
      "ruleProfileArtifactId": {
        "type": "string",
        "minLength": 1
      },
      "buildContextArtifactId": {
        "type": "string",
        "minLength": 1
      },
      "compileCommandsArtifactId": {
        "type": "string",
        "minLength": 1
      },
      "reviewScope": {
        "type": "object",
        "properties": {
          "files": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 1,
            "uniqueItems": true
          },
          "translationUnits": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 1,
            "uniqueItems": true
          },
          "symbols": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 1,
            "uniqueItems": true
          },
          "requirementIds": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 1,
            "uniqueItems": true
          },
          "exclusions": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 0
          }
        },
        "required": [
          "files",
          "translationUnits",
          "symbols",
          "requirementIds",
          "exclusions"
        ],
        "additionalProperties": false
      },
      "authorActorId": {
        "type": "string",
        "minLength": 1
      },
      "changeRequestId": {
        "anyOf": [
          {
            "type": "string",
            "minLength": 1
          },
          {
            "type": "null"
          }
        ]
      }
    },
    "required": [
      "schemaVersion",
      "simulation",
      "source",
      "requirementsArtifactId",
      "designArtifactId",
      "ruleProfileArtifactId",
      "buildContextArtifactId",
      "compileCommandsArtifactId",
      "reviewScope",
      "authorActorId",
      "changeRequestId"
    ],
    "additionalProperties": false
  },
  "urn:flowline:schema:tool-result:1": {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "$id": "urn:flowline:schema:tool-result:1",
    "oneOf": [
      {
        "type": "object",
        "properties": {
          "schemaVersion": {
            "const": 1
          },
          "simulation": {
            "type": "boolean"
          },
          "toolId": {
            "const": "static-analysis"
          },
          "status": {
            "enum": [
              "succeeded",
              "failed",
              "timeout"
            ]
          },
          "analyzer": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string",
                "minLength": 1
              },
              "version": {
                "type": "string",
                "minLength": 1
              }
            },
            "required": [
              "name",
              "version"
            ],
            "additionalProperties": false
          },
          "configurationDigest": {
            "type": "string",
            "pattern": "^[a-f0-9]{64}$"
          },
          "requestedTranslationUnits": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 1,
            "uniqueItems": true
          },
          "analyzedTranslationUnits": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 0,
            "uniqueItems": true
          },
          "unprocessedTranslationUnits": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 0,
            "uniqueItems": true
          },
          "diagnostics": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "diagnosticId": {
                  "type": "string",
                  "minLength": 1
                },
                "path": {
                  "type": "string",
                  "minLength": 1
                },
                "line": {
                  "type": "integer",
                  "minimum": 1
                },
                "ruleId": {
                  "type": "string",
                  "minLength": 1
                },
                "severity": {
                  "enum": [
                    "high",
                    "medium",
                    "low"
                  ]
                },
                "message": {
                  "type": "string",
                  "minLength": 1
                }
              },
              "required": [
                "diagnosticId",
                "path",
                "line",
                "ruleId",
                "severity",
                "message"
              ],
              "additionalProperties": false
            },
            "minItems": 0
          },
          "limitations": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 1
          }
        },
        "required": [
          "schemaVersion",
          "simulation",
          "toolId",
          "status",
          "analyzer",
          "configurationDigest",
          "requestedTranslationUnits",
          "analyzedTranslationUnits",
          "unprocessedTranslationUnits",
          "diagnostics",
          "limitations"
        ],
        "additionalProperties": false
      },
      {
        "type": "object",
        "properties": {
          "schemaVersion": {
            "const": 1
          },
          "simulation": {
            "type": "boolean"
          },
          "toolId": {
            "const": "boundary-check"
          },
          "status": {
            "enum": [
              "succeeded",
              "failed",
              "timeout"
            ]
          },
          "configurationDigest": {
            "type": "string",
            "pattern": "^[a-f0-9]{64}$"
          },
          "cases": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "caseId": {
                  "type": "string",
                  "minLength": 1
                },
                "expected": {
                  "type": "string",
                  "minLength": 1
                },
                "result": {
                  "enum": [
                    "pass",
                    "fail",
                    "error"
                  ]
                },
                "observation": {
                  "type": "string",
                  "minLength": 1
                }
              },
              "required": [
                "caseId",
                "expected",
                "result",
                "observation"
              ],
              "additionalProperties": false
            },
            "minItems": 1
          },
          "limitations": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 1
          }
        },
        "required": [
          "schemaVersion",
          "simulation",
          "toolId",
          "status",
          "configurationDigest",
          "cases",
          "limitations"
        ],
        "additionalProperties": false
      }
    ]
  },
  "urn:flowline:schema:tool-request:1": {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "$id": "urn:flowline:schema:tool-request:1",
    "title": "Allowlisted tool request; no shell command",
    "type": "object",
    "properties": {
      "toolId": {
        "enum": [
          "static-analysis",
          "boundary-check",
          "ai-review"
        ]
      },
      "invocationId": {
        "type": "string",
        "minLength": 1
      },
      "attemptId": {
        "type": "string",
        "minLength": 1
      },
      "inputDigest": {
        "type": "string",
        "pattern": "^[a-f0-9]{64}$"
      },
      "artifactIds": {
        "type": "array",
        "items": {
          "type": "string",
          "minLength": 1
        },
        "minItems": 1,
        "uniqueItems": true
      },
      "profileId": {
        "type": "string",
        "minLength": 1
      }
    },
    "required": [
      "toolId",
      "invocationId",
      "attemptId",
      "inputDigest",
      "artifactIds",
      "profileId"
    ],
    "additionalProperties": false
  },
  "urn:flowline:schema:review-output:1": {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "$id": "urn:flowline:schema:review-output:1",
    "title": "Untrusted AI review proposal v1",
    "type": "object",
    "properties": {
      "schemaVersion": {
        "const": 1
      },
      "simulation": {
        "type": "boolean"
      },
      "summary": {
        "type": "string",
        "minLength": 1
      },
      "coverage": {
        "type": "object",
        "properties": {
          "reviewedFiles": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 1,
            "uniqueItems": true
          },
          "unreviewedFiles": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 0,
            "uniqueItems": true
          },
          "requirementIds": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 1,
            "uniqueItems": true
          }
        },
        "required": [
          "reviewedFiles",
          "unreviewedFiles",
          "requirementIds"
        ],
        "additionalProperties": false
      },
      "findings": {
        "type": "array",
        "items": {
          "type": "object",
          "properties": {
            "candidateId": {
              "type": "string",
              "minLength": 1
            },
            "category": {
              "enum": [
                "memory_safety",
                "concurrency",
                "requirements",
                "coding_rule",
                "other"
              ]
            },
            "severity": {
              "enum": [
                "critical",
                "high",
                "medium",
                "low",
                "info"
              ]
            },
            "location": {
              "type": "object",
              "properties": {
                "sourceArtifactId": {
                  "type": "string",
                  "minLength": 1
                },
                "path": {
                  "type": "string",
                  "minLength": 1
                },
                "symbol": {
                  "type": "string",
                  "minLength": 1
                },
                "lineStart": {
                  "type": "integer",
                  "minimum": 1
                },
                "lineEnd": {
                  "type": "integer",
                  "minimum": 1
                }
              },
              "required": [
                "sourceArtifactId",
                "path",
                "symbol",
                "lineStart",
                "lineEnd"
              ],
              "additionalProperties": false
            },
            "claim": {
              "type": "string",
              "minLength": 1
            },
            "ruleRefs": {
              "type": "array",
              "items": {
                "type": "string",
                "minLength": 1
              },
              "minItems": 0
            },
            "requirementRefs": {
              "type": "array",
              "items": {
                "type": "string",
                "minLength": 1
              },
              "minItems": 0
            },
            "evidenceRefs": {
              "type": "array",
              "items": {
                "type": "string",
                "minLength": 1
              },
              "minItems": 1
            },
            "uncertainty": {
              "enum": [
                "low",
                "medium",
                "high"
              ]
            },
            "suggestedAction": {
              "type": "string",
              "minLength": 1
            }
          },
          "required": [
            "candidateId",
            "category",
            "severity",
            "location",
            "claim",
            "ruleRefs",
            "requirementRefs",
            "evidenceRefs",
            "uncertainty",
            "suggestedAction"
          ],
          "additionalProperties": false
        },
        "minItems": 0
      },
      "recommendation": {
        "enum": [
          "request_changes",
          "ready_for_human_review",
          "insufficient_context"
        ]
      },
      "limitations": {
        "type": "array",
        "items": {
          "type": "string",
          "minLength": 1
        },
        "minItems": 1
      }
    },
    "required": [
      "schemaVersion",
      "simulation",
      "summary",
      "coverage",
      "findings",
      "recommendation",
      "limitations"
    ],
    "additionalProperties": false
  },
  "urn:flowline:schema:core:2": {
    "$id": "urn:flowline:schema:core:2",
    "$defs": {
      "Role": {
        "type": "object",
        "properties": {
          "roleId": {
            "type": "string",
            "minLength": 1
          },
          "kind": {
            "enum": [
              "human",
              "ai",
              "service"
            ]
          },
          "autonomyTier": {
            "anyOf": [
              {
                "enum": [
                  "T1",
                  "T2",
                  "T3",
                  "T4"
                ]
              },
              {
                "type": "null"
              }
            ]
          },
          "capabilities": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 1,
            "uniqueItems": true
          }
        },
        "required": [
          "roleId",
          "kind",
          "autonomyTier",
          "capabilities"
        ],
        "additionalProperties": false
      },
      "Step": {
        "type": "object",
        "properties": {
          "stepId": {
            "type": "string",
            "minLength": 1
          },
          "title": {
            "type": "string",
            "minLength": 1
          },
          "kind": {
            "enum": [
              "deterministic",
              "ai",
              "human"
            ]
          },
          "roleId": {
            "type": "string",
            "minLength": 1
          },
          "dependsOn": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 0,
            "uniqueItems": true
          },
          "toolId": {
            "anyOf": [
              {
                "type": "string",
                "minLength": 1
              },
              {
                "type": "null"
              }
            ]
          },
          "subtaskId": {
            "anyOf": [
              {
                "type": "string",
                "minLength": 1
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "required": [
          "stepId",
          "title",
          "kind",
          "roleId",
          "dependsOn",
          "toolId",
          "subtaskId"
        ],
        "additionalProperties": false
      },
      "AllowedTool": {
        "type": "object",
        "properties": {
          "toolId": {
            "type": "string",
            "minLength": 1
          },
          "adapterVersion": {
            "type": "string",
            "minLength": 1
          },
          "requestSchemaRef": {
            "type": "string",
            "minLength": 1
          },
          "resultSchemaRef": {
            "type": "string",
            "minLength": 1
          },
          "effects": {
            "type": "array",
            "items": {
              "enum": [
                "read_source",
                "write_evidence"
              ]
            },
            "minItems": 1,
            "uniqueItems": true
          },
          "timeoutSeconds": {
            "type": "integer",
            "minimum": 1
          },
          "maxAttempts": {
            "type": "integer",
            "minimum": 1
          },
          "allowedRoleIds": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 1,
            "uniqueItems": true
          }
        },
        "required": [
          "toolId",
          "adapterVersion",
          "requestSchemaRef",
          "resultSchemaRef",
          "effects",
          "timeoutSeconds",
          "maxAttempts",
          "allowedRoleIds"
        ],
        "additionalProperties": false
      },
      "Gate": {
        "type": "object",
        "properties": {
          "gateId": {
            "type": "string",
            "minLength": 1
          },
          "stage": {
            "enum": [
              "entry",
              "validation",
              "exit"
            ]
          },
          "validator": {
            "type": "string",
            "minLength": 1
          },
          "validatorVersion": {
            "type": "string",
            "minLength": 1
          },
          "required": {
            "type": "boolean"
          },
          "params": {
            "type": "object"
          }
        },
        "required": [
          "gateId",
          "stage",
          "validator",
          "validatorVersion",
          "required",
          "params"
        ],
        "additionalProperties": false
      },
      "ExecutionContract": {
        "type": "object",
        "properties": {
          "contractVersion": {
            "const": "1.0.0"
          },
          "purpose": {
            "type": "string",
            "minLength": 1
          },
          "mode": {
            "enum": [
              "manual",
              "assisted",
              "conditional",
              "automatic"
            ]
          },
          "inputSchemaRef": {
            "type": "string",
            "minLength": 1
          },
          "outputSchemaRef": {
            "type": "string",
            "minLength": 1
          },
          "inputBindings": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "inputPointer": {
                  "type": "string"
                },
                "fromTaskId": {
                  "type": "string",
                  "minLength": 1
                },
                "fromPointer": {
                  "type": "string",
                  "minLength": 1
                }
              },
              "required": [
                "inputPointer",
                "fromTaskId",
                "fromPointer"
              ],
              "additionalProperties": false
            },
            "minItems": 0
          },
          "roles": {
            "type": "array",
            "items": {
              "$ref": "#/$defs/Role"
            },
            "minItems": 1
          },
          "steps": {
            "type": "array",
            "items": {
              "$ref": "#/$defs/Step"
            },
            "minItems": 1
          },
          "toolPolicy": {
            "type": "object",
            "properties": {
              "allowedTools": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/AllowedTool"
                },
                "minItems": 0
              },
              "network": {
                "enum": [
                  "none",
                  "allowlist"
                ]
              },
              "writeScope": {
                "const": "evidence_only"
              },
              "credentialsLocation": {
                "const": "runner_secret_store"
              }
            },
            "required": [
              "allowedTools",
              "network",
              "writeScope",
              "credentialsLocation"
            ],
            "additionalProperties": false
          },
          "gates": {
            "type": "array",
            "items": {
              "$ref": "#/$defs/Gate"
            },
            "minItems": 1
          },
          "approvalPolicy": {
            "type": "object",
            "properties": {
              "requiredRoleId": {
                "type": "string",
                "minLength": 1
              },
              "quorum": {
                "type": "integer",
                "minimum": 1
              },
              "distinctFromRoles": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1
                },
                "minItems": 0,
                "uniqueItems": true
              },
              "humanOnly": {
                "const": true
              },
              "subjectVersion": {
                "const": 1
              },
              "allowBlockingDeviation": {
                "const": false
              }
            },
            "required": [
              "requiredRoleId",
              "quorum",
              "distinctFromRoles",
              "humanOnly",
              "subjectVersion",
              "allowBlockingDeviation"
            ],
            "additionalProperties": false
          },
          "reworkPolicy": {
            "type": "object",
            "properties": {
              "targetTaskId": {
                "type": "string",
                "minLength": 1
              },
              "resetScope": {
                "const": "downstream"
              },
              "maxAttempts": {
                "type": "integer",
                "minimum": 1
              },
              "onExhausted": {
                "const": "human_escalation"
              }
            },
            "required": [
              "targetTaskId",
              "resetScope",
              "maxAttempts",
              "onExhausted"
            ],
            "additionalProperties": false
          },
          "evidencePolicy": {
            "type": "object",
            "properties": {
              "requiredKinds": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1
                },
                "minItems": 1,
                "uniqueItems": true
              },
              "immutable": {
                "const": true
              },
              "contentHash": {
                "const": "sha256"
              },
              "jsonCanonicalization": {
                "const": "RFC8785"
              }
            },
            "required": [
              "requiredKinds",
              "immutable",
              "contentHash",
              "jsonCanonicalization"
            ],
            "additionalProperties": false
          },
          "traceability": {
            "type": "object",
            "properties": {
              "wbsId": {
                "type": "string",
                "minLength": 1
              },
              "requirementRefs": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1
                },
                "minItems": 0,
                "uniqueItems": true
              }
            },
            "required": [
              "wbsId",
              "requirementRefs"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "contractVersion",
          "purpose",
          "mode",
          "inputSchemaRef",
          "outputSchemaRef",
          "inputBindings",
          "roles",
          "steps",
          "toolPolicy",
          "gates",
          "approvalPolicy",
          "reworkPolicy",
          "evidencePolicy",
          "traceability"
        ],
        "additionalProperties": false
      },
      "ToolInvocation": {
        "type": "object",
        "properties": {
          "invocationId": {
            "type": "string",
            "minLength": 1
          },
          "attemptId": {
            "type": "string",
            "minLength": 1
          },
          "stepId": {
            "type": "string",
            "minLength": 1
          },
          "toolId": {
            "type": "string",
            "minLength": 1
          },
          "adapterVersion": {
            "type": "string",
            "minLength": 1
          },
          "idempotencyKey": {
            "type": "string",
            "minLength": 1
          },
          "executorActorId": {
            "type": "string",
            "minLength": 1
          },
          "request": {
            "$ref": "urn:flowline:schema:tool-request:1"
          },
          "requestDigest": {
            "type": "string",
            "pattern": "^[a-f0-9]{64}$"
          },
          "status": {
            "enum": [
              "queued",
              "running",
              "succeeded",
              "failed",
              "timeout",
              "cancelled"
            ]
          },
          "startedAt": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ]
          },
          "finishedAt": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time"
              },
              {
                "type": "null"
              }
            ]
          },
          "resultArtifactId": {
            "anyOf": [
              {
                "type": "string",
                "minLength": 1
              },
              {
                "type": "null"
              }
            ]
          },
          "error": {
            "anyOf": [
              {
                "type": "string",
                "minLength": 1
              },
              {
                "type": "null"
              }
            ]
          },
          "simulation": {
            "type": "boolean"
          },
          "provenance": {
            "type": "object"
          }
        },
        "required": [
          "invocationId",
          "attemptId",
          "stepId",
          "toolId",
          "adapterVersion",
          "idempotencyKey",
          "executorActorId",
          "request",
          "requestDigest",
          "status",
          "startedAt",
          "finishedAt",
          "resultArtifactId",
          "error",
          "simulation",
          "provenance"
        ],
        "additionalProperties": false,
        "allOf": [
          {
            "if": {
              "properties": {
                "status": {
                  "const": "queued"
                }
              },
              "required": [
                "status"
              ]
            },
            "then": {
              "properties": {
                "startedAt": {
                  "type": "null"
                },
                "finishedAt": {
                  "type": "null"
                },
                "resultArtifactId": {
                  "type": "null"
                }
              }
            }
          },
          {
            "if": {
              "properties": {
                "status": {
                  "const": "running"
                }
              },
              "required": [
                "status"
              ]
            },
            "then": {
              "properties": {
                "startedAt": {
                  "type": "string",
                  "format": "date-time"
                },
                "finishedAt": {
                  "type": "null"
                },
                "resultArtifactId": {
                  "type": "null"
                }
              }
            }
          },
          {
            "if": {
              "properties": {
                "status": {
                  "enum": [
                    "succeeded",
                    "failed",
                    "timeout",
                    "cancelled"
                  ]
                }
              },
              "required": [
                "status"
              ]
            },
            "then": {
              "properties": {
                "finishedAt": {
                  "type": "string",
                  "format": "date-time"
                }
              }
            }
          },
          {
            "if": {
              "properties": {
                "status": {
                  "const": "succeeded"
                }
              },
              "required": [
                "status"
              ]
            },
            "then": {
              "properties": {
                "startedAt": {
                  "type": "string",
                  "format": "date-time"
                },
                "resultArtifactId": {
                  "type": "string",
                  "minLength": 1
                },
                "error": {
                  "type": "null"
                }
              }
            }
          },
          {
            "if": {
              "properties": {
                "status": {
                  "enum": [
                    "failed",
                    "timeout"
                  ]
                }
              },
              "required": [
                "status"
              ]
            },
            "then": {
              "properties": {
                "error": {
                  "type": "string",
                  "minLength": 1
                }
              }
            }
          }
        ]
      },
      "Disposition": {
        "type": "object",
        "properties": {
          "findingId": {
            "type": "string",
            "minLength": 1
          },
          "candidateId": {
            "anyOf": [
              {
                "type": "string",
                "minLength": 1
              },
              {
                "type": "null"
              }
            ]
          },
          "originAttemptId": {
            "type": "string",
            "minLength": 1
          },
          "severity": {
            "enum": [
              "critical",
              "high",
              "medium",
              "low",
              "info"
            ]
          },
          "sourceFindingRefs": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "artifactId": {
                  "type": "string",
                  "minLength": 1
                },
                "kind": {
                  "enum": [
                    "tool_diagnostic",
                    "ai_candidate"
                  ]
                },
                "itemId": {
                  "type": "string",
                  "minLength": 1
                }
              },
              "required": [
                "artifactId",
                "kind",
                "itemId"
              ],
              "additionalProperties": false
            },
            "minItems": 1
          },
          "decision": {
            "enum": [
              "confirmed_defect",
              "false_positive",
              "fixed",
              "accepted_deviation",
              "deferred"
            ]
          },
          "actorId": {
            "type": "string",
            "minLength": 1
          },
          "roleId": {
            "type": "string",
            "minLength": 1
          },
          "at": {
            "type": "string",
            "format": "date-time"
          },
          "rationale": {
            "type": "string",
            "minLength": 1
          },
          "evidenceRefs": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 1,
            "uniqueItems": true
          },
          "verificationEvidenceRefs": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1
            },
            "minItems": 0,
            "uniqueItems": true
          },
          "identityAssurance": {
            "enum": [
              "demo",
              "server_session"
            ]
          }
        },
        "required": [
          "findingId",
          "candidateId",
          "originAttemptId",
          "severity",
          "sourceFindingRefs",
          "decision",
          "actorId",
          "roleId",
          "at",
          "rationale",
          "evidenceRefs",
          "verificationEvidenceRefs",
          "identityAssurance"
        ],
        "additionalProperties": false
      },
      "EntryDecision": {
        "type": "object",
        "properties": {
          "subject": {
            "type": "object",
            "properties": {
              "instanceId": {
                "type": "string",
                "minLength": 1
              },
              "taskId": {
                "type": "string",
                "minLength": 1
              },
              "attemptId": {
                "type": "string",
                "minLength": 1
              },
              "contractDigest": {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              },
              "inputDigest": {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              },
              "dependencyDigest": {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              },
              "roleBindingsDigest": {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              }
            },
            "required": [
              "instanceId",
              "taskId",
              "attemptId",
              "contractDigest",
              "inputDigest",
              "dependencyDigest",
              "roleBindingsDigest"
            ],
            "additionalProperties": false
          },
          "subjectDigest": {
            "type": "string",
            "pattern": "^[a-f0-9]{64}$"
          },
          "evaluatedAt": {
            "type": "string",
            "format": "date-time"
          },
          "evaluatorActorId": {
            "type": "string",
            "minLength": 1
          },
          "result": {
            "enum": [
              "pass",
              "fail",
              "error",
              "unknown"
            ]
          },
          "gateResults": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "gateId": {
                  "type": "string",
                  "minLength": 1
                },
                "result": {
                  "enum": [
                    "pass",
                    "fail",
                    "error",
                    "unknown"
                  ]
                },
                "reason": {
                  "type": "string",
                  "minLength": 1
                }
              },
              "required": [
                "gateId",
                "result",
                "reason"
              ],
              "additionalProperties": false
            },
            "minItems": 1
          },
          "simulation": {
            "type": "boolean"
          }
        },
        "required": [
          "subject",
          "subjectDigest",
          "evaluatedAt",
          "evaluatorActorId",
          "result",
          "gateResults",
          "simulation"
        ],
        "additionalProperties": false
      },
      "Approval": {
        "type": "object",
        "properties": {
          "approvalId": {
            "type": "string",
            "minLength": 1
          },
          "stage": {
            "const": "completion"
          },
          "decision": {
            "enum": [
              "approved",
              "changes_requested"
            ]
          },
          "actorId": {
            "type": "string",
            "minLength": 1
          },
          "roleId": {
            "type": "string",
            "minLength": 1
          },
          "at": {
            "type": "string",
            "format": "date-time"
          },
          "subjectDigest": {
            "type": "string",
            "pattern": "^[a-f0-9]{64}$"
          },
          "reason": {
            "type": "string",
            "minLength": 1
          },
          "identityAssurance": {
            "enum": [
              "demo",
              "server_session"
            ]
          }
        },
        "required": [
          "approvalId",
          "stage",
          "decision",
          "actorId",
          "roleId",
          "at",
          "subjectDigest",
          "reason",
          "identityAssurance"
        ],
        "additionalProperties": false
      }
    }
  },
  "urn:flowline:schema:activity-input:1": {
    "type": "object",
    "properties": {
      "schemaVersion": {
        "const": 1
      },
      "simulation": {
        "const": true
      },
      "objective": {
        "type": "string",
        "minLength": 1
      },
      "context": {
        "type": "object"
      },
      "artifactIds": {
        "type": "array",
        "items": {
          "type": "string",
          "minLength": 1
        },
        "uniqueItems": true
      },
      "authorActorId": {
        "type": "string",
        "minLength": 1
      }
    },
    "required": [
      "schemaVersion",
      "simulation",
      "objective",
      "context",
      "artifactIds",
      "authorActorId"
    ],
    "additionalProperties": false,
    "$id": "urn:flowline:schema:activity-input:1"
  },
  "urn:flowline:schema:activity-output:1": {
    "type": "object",
    "properties": {
      "schemaVersion": {
        "const": 1
      },
      "simulation": {
        "const": true
      },
      "summary": {
        "type": "string",
        "minLength": 1
      },
      "deliverables": {
        "type": "array",
        "minItems": 1,
        "items": {
          "type": "object",
          "properties": {
            "id": {
              "type": "string",
              "minLength": 1
            },
            "title": {
              "type": "string",
              "minLength": 1
            },
            "content": {
              "type": "string",
              "minLength": 1
            },
            "evidenceRefs": {
              "type": "array",
              "items": {
                "type": "string",
                "minLength": 1
              },
              "uniqueItems": true
            }
          },
          "required": [
            "id",
            "title",
            "content",
            "evidenceRefs"
          ],
          "additionalProperties": false
        }
      },
      "limitations": {
        "type": "array",
        "items": {
          "type": "string",
          "minLength": 1
        }
      }
    },
    "required": [
      "schemaVersion",
      "simulation",
      "summary",
      "deliverables",
      "limitations"
    ],
    "additionalProperties": false,
    "$id": "urn:flowline:schema:activity-output:1"
  }
};
function resolveSchema(ref, root) {
  if (typeof ref !== "string") return null;
  const at = ref.indexOf("#"), base = at < 0 ? ref : ref.slice(0, at), fragment = at < 0 ? "" : ref.slice(at + 1);
  const document = base ? (own(SCHEMAS, base) ? SCHEMAS[base] : null) : root;
  if (!document) return null;
  try { const schema = fragment ? pointerGet(document, fragment) : document; return schema === undefined ? null : { schema, root: document }; }
  catch { return null; }
}
export const hasSchema = ref => !!resolveSchema(ref, null);
const KEYWORDS = new Set(["$schema","$id","$ref","$defs","title","description","$comment","default","examples","type","const","enum","required","properties","additionalProperties","items","minItems","maxItems","uniqueItems","minLength","maxLength","pattern","format","minimum","maximum","exclusiveMinimum","exclusiveMaximum","allOf","anyOf","oneOf","if","then","else","not","minProperties","maxProperties"]);
function same(a,b) { try { return canonicalJson(a) === canonicalJson(b); } catch { return false; } }
export function validateSchema(ref, value) {
  const located = resolveSchema(ref, null);
  if (!located) return ["지원하지 않는 스키마: " + String(ref)];
  const errors = [];
  try { canonicalJson(value); } catch (error) { return [error.message]; }
  function check(schema, item, path, root, out, depth) {
    if (depth > 100) { out.push(path + ": 스키마 깊이 초과"); return; }
    if (schema === true) return;
    if (schema === false || !jsonObject(schema)) { out.push(path + ": 허용되지 않은 값"); return; }
    const unsupported = Object.keys(schema).filter(key => !KEYWORDS.has(key));
    if (unsupported.length) { out.push(path + ": 지원하지 않는 schema keyword " + unsupported.join(", ")); return; }
    if (schema.$ref) {
      const found = resolveSchema(schema.$ref, root);
      if (!found) out.push(path + ": 미등록 schema reference " + schema.$ref);
      else check(found.schema, item, path, found.root, out, depth + 1);
    }
    const trial = sub => { const failures = []; check(sub, item, path, root, failures, depth + 1); return failures; };
    if (schema.allOf) schema.allOf.forEach(sub => out.push(...trial(sub)));
    if (schema.anyOf && !schema.anyOf.some(sub => trial(sub).length === 0)) out.push(path + ": anyOf 불일치");
    if (schema.oneOf && schema.oneOf.filter(sub => trial(sub).length === 0).length !== 1) out.push(path + ": oneOf 불일치");
    if (schema.not && !trial(schema.not).length) out.push(path + ": 금지된 값");
    if (schema.if) { const branch = trial(schema.if).length ? schema.else : schema.then; if (branch !== undefined) out.push(...trial(branch)); }
    if (own(schema,"const") && !same(item,schema.const)) out.push(path + ": const 불일치");
    if (schema.enum && !schema.enum.some(option => same(item,option))) out.push(path + ": 허용 값 불일치");
    if (schema.type) {
      const types = Array.isArray(schema.type) ? schema.type : [schema.type];
      const actual = item === null ? "null" : Array.isArray(item) ? "array" : typeof item;
      if (!types.some(type => type === actual || (type === "integer" && typeof item === "number" && Number.isInteger(item)))) { out.push(path + ": type " + types.join("|") + " 필요"); return; }
    }
    if (typeof item === "string") {
      const size = Array.from(item).length;
      if (schema.minLength !== undefined && size < schema.minLength) out.push(path + ": 문자열이 너무 짧음");
      if (schema.maxLength !== undefined && size > schema.maxLength) out.push(path + ": 문자열이 너무 김");
      if (schema.pattern && !(new RegExp(schema.pattern, "u")).test(item)) out.push(path + ": pattern 불일치");
      if (schema.format === "date-time" && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(item) || !Number.isFinite(Date.parse(item)))) out.push(path + ": date-time 불일치");
      else if (schema.format && schema.format !== "date-time") out.push(path + ": 지원하지 않는 format " + schema.format);
    }
    if (typeof item === "number") {
      if (schema.minimum !== undefined && item < schema.minimum) out.push(path + ": minimum 미충족");
      if (schema.maximum !== undefined && item > schema.maximum) out.push(path + ": maximum 초과");
      if (schema.exclusiveMinimum !== undefined && item <= schema.exclusiveMinimum) out.push(path + ": exclusiveMinimum 미충족");
      if (schema.exclusiveMaximum !== undefined && item >= schema.exclusiveMaximum) out.push(path + ": exclusiveMaximum 초과");
    }
    if (Array.isArray(item)) {
      if (schema.minItems !== undefined && item.length < schema.minItems) out.push(path + ": 필수 항목 부족");
      if (schema.maxItems !== undefined && item.length > schema.maxItems) out.push(path + ": 항목 수 초과");
      if (schema.uniqueItems && new Set(item.map(canonicalJson)).size !== item.length) out.push(path + ": 중복 항목");
      if (schema.items !== undefined) item.forEach((entry,index) => check(schema.items,entry,path+"/"+index,root,out,depth+1));
    }
    if (jsonObject(item)) {
      (schema.required || []).forEach(key => { if (!own(item,key)) out.push(path + "/" + key + ": 필수 값 누락"); });
      if (schema.minProperties !== undefined && Object.keys(item).length < schema.minProperties) out.push(path + ": 필수 속성 부족");
      if (schema.maxProperties !== undefined && Object.keys(item).length > schema.maxProperties) out.push(path + ": 속성 수 초과");
      Object.keys(item).forEach(key => {
        if (own(schema.properties || {},key)) check(schema.properties[key],item[key],path+"/"+key,root,out,depth+1);
        else if (schema.additionalProperties === false) out.push(path + "/" + key + ": 정의되지 않은 속성");
        else if (jsonObject(schema.additionalProperties)) check(schema.additionalProperties,item[key],path+"/"+key,root,out,depth+1);
      });
    }
  }
  try { check(located.schema,value,"$",located.root,errors,0); } catch (error) { errors.push("스키마 검사 실패: " + error.message); }
  return errors;
}

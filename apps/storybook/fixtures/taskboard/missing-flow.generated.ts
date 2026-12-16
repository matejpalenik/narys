// Generated from the archived TaskBoard snapshot by generate-scoped-taskboard-journey.mts --historical.
// urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4
import type { ScopedInspectorResponse } from '@narys/projection/scoped-model';
import type { ArchitectureMapData, MapInspection } from '@narys/ui/components/architecture-map';

// prettier-ignore
export const missing = {
  "columns": [
    [
      {
        "node": {
          "id": "node:0b48f13cf01b02935da8ad4eebad83257acdc6587a575d4ab9be09c5c85cb45e",
          "identity": "primary",
          "kind": "Operation",
          "recordKind": "Operation",
          "variant": "operation",
          "primaryId": "urn:narys:sir:record:3c06292a5918b4ef3655a87046ea8317ee58b866eb0d7a06bdc14c678b4f97bb",
          "label": "Create a task",
          "labelBasis": "descriptive-name",
          "mode": "leaf",
          "represented": {
            "kind": "inline",
            "ids": [
              "urn:narys:sir:record:3c06292a5918b4ef3655a87046ea8317ee58b866eb0d7a06bdc14c678b4f97bb"
            ]
          },
          "endpointMembers": {
            "kind": "inline",
            "ids": [
              "urn:narys:sir:record:3c06292a5918b4ef3655a87046ea8317ee58b866eb0d7a06bdc14c678b4f97bb"
            ]
          },
          "contributingRecordIds": [],
          "membershipSupportIds": [
            "urn:narys:sir:association:9052c313a7a3a67fb0fea6d34020bcd85822f7803ff0a28ad738c38fd79d3a86"
          ],
          "facets": [],
          "supportBases": [
            "fixture"
          ],
          "roles": [],
          "navigation": [
            {
              "kind": "open-focus",
              "anchorId": "urn:narys:sir:record:3c06292a5918b4ef3655a87046ea8317ee58b866eb0d7a06bdc14c678b4f97bb",
              "lens": "implementations",
              "perspective": "architecture",
              "detail": "detailed"
            }
          ],
          "disclosures": []
        },
        "children": [
          {
            "node": {
              "id": "node:d3e6cd01b2e6388616852f03df29bb7d41c952f2d0c6bd08cdb1e4b3c3be918e",
              "identity": "primary",
              "kind": "Action",
              "recordKind": "Assignment",
              "variant": "assignment",
              "primaryId": "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d",
              "label": "Assignment",
              "labelBasis": "registered-kind",
              "mode": "collapsed",
              "represented": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:07a846370cfee29e9b261dc1f746c49a08cc8b825efc97122e435989350152db",
                  "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d",
                  "urn:narys:sir:record:5c5386c9fbd568b3cddd7c8ef0c3bb9ccdf5f55b65e6d9cf674fa8bea23db41a",
                  "urn:narys:sir:record:782bd53123c4d4ac932a2230f820e89578164c64c825a39c507e27ca50125223",
                  "urn:narys:sir:record:8db7e9b31a22c15d420e49d2dfce7b66d37ba3aa20edf83d79d6723a905bd272",
                  "urn:narys:sir:record:bad0d14f1c6da1f1dbb3cc253e96fd1e05caeff59bdfb41a7d80210209b57233",
                  "urn:narys:sir:record:df3cfecf70aa5762100160e73f48dcfedef43ad4c2f7964b776667079b68ea46"
                ]
              },
              "endpointMembers": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:07a846370cfee29e9b261dc1f746c49a08cc8b825efc97122e435989350152db",
                  "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d",
                  "urn:narys:sir:record:5c5386c9fbd568b3cddd7c8ef0c3bb9ccdf5f55b65e6d9cf674fa8bea23db41a",
                  "urn:narys:sir:record:782bd53123c4d4ac932a2230f820e89578164c64c825a39c507e27ca50125223",
                  "urn:narys:sir:record:8db7e9b31a22c15d420e49d2dfce7b66d37ba3aa20edf83d79d6723a905bd272",
                  "urn:narys:sir:record:bad0d14f1c6da1f1dbb3cc253e96fd1e05caeff59bdfb41a7d80210209b57233",
                  "urn:narys:sir:record:df3cfecf70aa5762100160e73f48dcfedef43ad4c2f7964b776667079b68ea46"
                ]
              },
              "contributingRecordIds": [],
              "membershipSupportIds": [],
              "facets": [],
              "supportBases": [
                "deterministic"
              ],
              "roles": [],
              "navigation": [
                {
                  "kind": "open-focus",
                  "anchorId": "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d",
                  "lens": "behaviour",
                  "perspective": "behaviour",
                  "detail": "detailed"
                },
                {
                  "kind": "expand-inline",
                  "anchorId": "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d",
                  "lens": "behaviour"
                }
              ],
              "disclosures": [
                {
                  "reason": "opaque-interior",
                  "subjectId": "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d"
                }
              ]
            },
            "label": "Call fetch"
          },
          {
            "node": {
              "id": "node:4c4fc45a122b9d8d2e8ca3718bc43171c2aa06e1c02fed2ff0d3eae835693a57",
              "identity": "primary",
              "kind": "Decision",
              "recordKind": "Decision",
              "variant": "decision",
              "primaryId": "urn:narys:sir:record:c107cd1b4af7d49d7f97d2d35ddf9a465b5bceb1e7bfe08d9f1ce09280bc1992",
              "label": "Decision",
              "labelBasis": "registered-kind",
              "mode": "collapsed",
              "represented": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:2a743d769136fb2b38ad45a0a87d4d26e653c81f18aa58d5ca9de346c4ed1e75",
                  "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
                  "urn:narys:sir:record:4dd2b5301c31d0ade7dd3ebca1bf2e03086a72a70bd99f6996d83ab261c84230",
                  "urn:narys:sir:record:6a3587d14a0e4a8fc261e2ba8af4b077ec80c5600b05ffad058bddb3585c9498",
                  "urn:narys:sir:record:c107cd1b4af7d49d7f97d2d35ddf9a465b5bceb1e7bfe08d9f1ce09280bc1992",
                  "urn:narys:sir:record:c894221bb033f50a544219ea0861a832b5d5f58f1f09eda39d3ca4d05c77b93b",
                  "urn:narys:sir:record:f1bce2dd1d152a0470d5f2b7808496841817c392a97c5f464ed51926bbf631c8"
                ]
              },
              "endpointMembers": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:2a743d769136fb2b38ad45a0a87d4d26e653c81f18aa58d5ca9de346c4ed1e75",
                  "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
                  "urn:narys:sir:record:4dd2b5301c31d0ade7dd3ebca1bf2e03086a72a70bd99f6996d83ab261c84230",
                  "urn:narys:sir:record:6a3587d14a0e4a8fc261e2ba8af4b077ec80c5600b05ffad058bddb3585c9498",
                  "urn:narys:sir:record:c107cd1b4af7d49d7f97d2d35ddf9a465b5bceb1e7bfe08d9f1ce09280bc1992",
                  "urn:narys:sir:record:c894221bb033f50a544219ea0861a832b5d5f58f1f09eda39d3ca4d05c77b93b",
                  "urn:narys:sir:record:f1bce2dd1d152a0470d5f2b7808496841817c392a97c5f464ed51926bbf631c8"
                ]
              },
              "contributingRecordIds": [],
              "membershipSupportIds": [],
              "facets": [],
              "supportBases": [
                "deterministic"
              ],
              "roles": [],
              "navigation": [
                {
                  "kind": "open-focus",
                  "anchorId": "urn:narys:sir:record:c107cd1b4af7d49d7f97d2d35ddf9a465b5bceb1e7bfe08d9f1ce09280bc1992",
                  "lens": "behaviour",
                  "perspective": "behaviour",
                  "detail": "detailed"
                },
                {
                  "kind": "expand-inline",
                  "anchorId": "urn:narys:sir:record:c107cd1b4af7d49d7f97d2d35ddf9a465b5bceb1e7bfe08d9f1ce09280bc1992",
                  "lens": "behaviour"
                }
              ],
              "disclosures": [
                {
                  "reason": "opaque-interior",
                  "subjectId": "urn:narys:sir:record:c107cd1b4af7d49d7f97d2d35ddf9a465b5bceb1e7bfe08d9f1ce09280bc1992"
                }
              ]
            },
            "label": "response.ok check failed?",
            "branch": {
              "regionId": "node:7f3997476394122b9011f7d970edc574bc13cc9ad1ca1ebcd36288c54a165c40",
              "steps": [
                {
                  "node": {
                    "id": "node:4e5c25ebc62073b8f49f2b779f065c8fb17411b6c85c3d03f1c24679d82e79f2",
                    "identity": "primary",
                    "kind": "ControlTransfer",
                    "recordKind": "Throw",
                    "variant": "throw",
                    "primaryId": "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
                    "label": "Throw",
                    "labelBasis": "registered-kind",
                    "mode": "collapsed",
                    "represented": {
                      "kind": "inline",
                      "ids": [
                        "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
                        "urn:narys:sir:record:c894221bb033f50a544219ea0861a832b5d5f58f1f09eda39d3ca4d05c77b93b"
                      ]
                    },
                    "endpointMembers": {
                      "kind": "inline",
                      "ids": [
                        "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
                        "urn:narys:sir:record:c894221bb033f50a544219ea0861a832b5d5f58f1f09eda39d3ca4d05c77b93b"
                      ]
                    },
                    "contributingRecordIds": [],
                    "membershipSupportIds": [],
                    "facets": [],
                    "supportBases": [
                      "deterministic"
                    ],
                    "roles": [],
                    "navigation": [
                      {
                        "kind": "open-focus",
                        "anchorId": "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
                        "lens": "behaviour",
                        "perspective": "behaviour",
                        "detail": "detailed"
                      },
                      {
                        "kind": "expand-inline",
                        "anchorId": "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
                        "lens": "behaviour"
                      }
                    ],
                    "disclosures": [
                      {
                        "reason": "opaque-interior",
                        "subjectId": "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f"
                      }
                    ],
                    "parentNodeId": "node:7f3997476394122b9011f7d970edc574bc13cc9ad1ca1ebcd36288c54a165c40"
                  },
                  "label": "Throw Error"
                }
              ]
            }
          },
          {
            "node": {
              "id": "node:9de853b32b716b46ec164a13f11045c3d34d08cc7459bb92e73f0ce4fb34c368",
              "identity": "primary",
              "kind": "ControlPoint",
              "recordKind": "ControlPoint",
              "variant": "junction",
              "primaryId": "urn:narys:sir:record:dadc93b98b4aadf723d2023e85508392bf9b3ca2e2620f6f26e6f53a249304b1",
              "label": "ControlPoint",
              "labelBasis": "registered-kind",
              "mode": "leaf",
              "represented": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:dadc93b98b4aadf723d2023e85508392bf9b3ca2e2620f6f26e6f53a249304b1"
                ]
              },
              "endpointMembers": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:dadc93b98b4aadf723d2023e85508392bf9b3ca2e2620f6f26e6f53a249304b1"
                ]
              },
              "contributingRecordIds": [],
              "membershipSupportIds": [],
              "facets": [],
              "supportBases": [
                "deterministic"
              ],
              "roles": [],
              "navigation": [],
              "disclosures": []
            },
            "label": "Function exit"
          }
        ],
        "flow": {
          "sceneId": "scene:a98ec2c3c888a77fd6cfeafb1e8ee5e1047a9ab5b893259276bb85c9950b92f9",
          "coverage": {
            "analysis": "behavior",
            "gapIds": [],
            "status": "complete",
            "subjectId": "urn:narys:sir:record:7472f0db683d8893d47de64f941545e67d8a83927dae9692a883949ede1caea0"
          },
          "limitations": [],
          "inventory": [
            {
              "id": "urn:narys:sir:record:03b60fc9a000db4408b42ee0304a59071581e5ee1159d478a55326b0b1ec1000",
              "sourceId": "urn:narys:sir:record:4dd2b5301c31d0ade7dd3ebca1bf2e03086a72a70bd99f6996d83ab261c84230",
              "targetId": "urn:narys:sir:record:dadc93b98b4aadf723d2023e85508392bf9b3ca2e2620f6f26e6f53a249304b1",
              "transitionKind": "false",
              "guardId": "urn:narys:sir:record:7e7231641d391bf3bb4ed876d11b11c4861fc26c45e4e8a19f9d423e70c76b10",
              "evidenceIds": [
                "urn:narys:sir:record:228a90a185f02539cbde86341e19f6f77e489174a27372b673fe003844a679a6"
              ],
              "edgeId": "edge:70db98933e9273778217c92d270dde98f45a225f87f7503ff76a627164dd2059"
            },
            {
              "id": "urn:narys:sir:record:1952146d5da4f769b37abadd0c18d197d741b2492af4d1ce23d6e7be149912f4",
              "sourceId": "urn:narys:sir:record:df3cfecf70aa5762100160e73f48dcfedef43ad4c2f7964b776667079b68ea46",
              "targetId": "urn:narys:sir:record:2a0cff7ec6e4287d9614dc6c9d45f743abf6cb9693373b654e822ce908478027",
              "transitionKind": "exception",
              "evidenceIds": [
                "urn:narys:sir:record:1949538fab67b1c745f0b9a381fba382a88023fbd3be6cbec63cce0f756d9030"
              ],
              "edgeId": "edge:a5f558d23f3aa67ac473ada922a0eb845cbb917917cf6c2d96bf3f7819427ec3"
            },
            {
              "id": "urn:narys:sir:record:23699d25f870bee31de1bfb02e7c703a3ca67859fe7dcbd1bcd25b5a100cd654",
              "sourceId": "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d",
              "targetId": "urn:narys:sir:record:6a3587d14a0e4a8fc261e2ba8af4b077ec80c5600b05ffad058bddb3585c9498",
              "transitionKind": "normal",
              "evidenceIds": [
                "urn:narys:sir:record:e4f3ac1db35bb116c2ba54d8cd778d808bd2a1bb8624d2b5d3ffacafefa1249d"
              ],
              "edgeId": "edge:69fa92af3a453554e7098db67b3b71a53e276b22f09f764e7a0abee92d83cc9e"
            },
            {
              "id": "urn:narys:sir:record:2627ebe1cf29337a26adb48eb613a2913291d57559667f0cf74860e42ab0e085",
              "sourceId": "urn:narys:sir:record:6a3587d14a0e4a8fc261e2ba8af4b077ec80c5600b05ffad058bddb3585c9498",
              "targetId": "urn:narys:sir:record:4dd2b5301c31d0ade7dd3ebca1bf2e03086a72a70bd99f6996d83ab261c84230",
              "transitionKind": "normal",
              "evidenceIds": [
                "urn:narys:sir:record:747a7e3c14d895c6d77e2b2d08aa85f83ed37b06def04bd4c379143544f4f546"
              ],
              "edgeId": "edge:f2e666b54d8c5d9c226391620eff271fe6b1ae5c144e2920e59c9c90c959ad74"
            },
            {
              "id": "urn:narys:sir:record:27cf9c6b68c378bb2e3fca6769cd78d99ea544051d554583c2301321704eb590",
              "sourceId": "urn:narys:sir:record:782bd53123c4d4ac932a2230f820e89578164c64c825a39c507e27ca50125223",
              "targetId": "urn:narys:sir:record:bad0d14f1c6da1f1dbb3cc253e96fd1e05caeff59bdfb41a7d80210209b57233",
              "transitionKind": "normal",
              "evidenceIds": [
                "urn:narys:sir:record:fd1efb8ea179469d56c6e66162c75ef62b7cc03a4e287c6364bb5b61f9cf57a5"
              ]
            },
            {
              "id": "urn:narys:sir:record:2efd5116844dac7c4426fcdd08971ff586495bc1e470538d46ec3cc52e9c4800",
              "sourceId": "urn:narys:sir:record:6a3587d14a0e4a8fc261e2ba8af4b077ec80c5600b05ffad058bddb3585c9498",
              "targetId": "urn:narys:sir:record:2a0cff7ec6e4287d9614dc6c9d45f743abf6cb9693373b654e822ce908478027",
              "transitionKind": "exception",
              "evidenceIds": [
                "urn:narys:sir:record:747a7e3c14d895c6d77e2b2d08aa85f83ed37b06def04bd4c379143544f4f546"
              ],
              "edgeId": "edge:8373d8c680be89b61d1136f654e75ce1f0e555ba9689fda14c54350972698001"
            },
            {
              "id": "urn:narys:sir:record:4a2339cc57f064dced2ede0e634eba8242170c4e6562185f3e4d904a2a314b36",
              "sourceId": "urn:narys:sir:record:bad0d14f1c6da1f1dbb3cc253e96fd1e05caeff59bdfb41a7d80210209b57233",
              "targetId": "urn:narys:sir:record:2a0cff7ec6e4287d9614dc6c9d45f743abf6cb9693373b654e822ce908478027",
              "transitionKind": "exception",
              "evidenceIds": [
                "urn:narys:sir:record:51a1a52c22ee4c12c41aedf1a847c15ff9eb5954ec2ea0797290e1fe5684a4c5"
              ],
              "edgeId": "edge:56a4ceb993a87ebd0c4e4a8d1049a94e26bf88422a46a9115bcbb7dea92b2d07"
            },
            {
              "id": "urn:narys:sir:record:549806f500c90cd9dc34ee2ddefa2a61d2f96cef665a59a5bce600757f37b783",
              "sourceId": "urn:narys:sir:record:4dd2b5301c31d0ade7dd3ebca1bf2e03086a72a70bd99f6996d83ab261c84230",
              "targetId": "urn:narys:sir:record:2a743d769136fb2b38ad45a0a87d4d26e653c81f18aa58d5ca9de346c4ed1e75",
              "transitionKind": "true",
              "guardId": "urn:narys:sir:record:7e7231641d391bf3bb4ed876d11b11c4861fc26c45e4e8a19f9d423e70c76b10",
              "evidenceIds": [
                "urn:narys:sir:record:228a90a185f02539cbde86341e19f6f77e489174a27372b673fe003844a679a6"
              ],
              "edgeId": "edge:182f25a1adce82eff9f6c7e598638270db86856b52b281c26625aa4b11964a00"
            },
            {
              "id": "urn:narys:sir:record:5e46665eec8db93b36c7d860b87626382bbae3845748328e20053c699f852ed4",
              "sourceId": "urn:narys:sir:record:342975783cfae78c7ca4338a1652029dd49aed2ce4dc8adc090f225153372e33",
              "targetId": "urn:narys:sir:record:8db7e9b31a22c15d420e49d2dfce7b66d37ba3aa20edf83d79d6723a905bd272",
              "transitionKind": "normal",
              "evidenceIds": [
                "urn:narys:sir:record:9ec8887d6e9e376844a839f5569e05c74bc10886d77b1f4415d199f628ac3abe"
              ],
              "edgeId": "edge:d239340853728d5a675ba82298188c9123096df9e4fd78b036016f71a334cba1"
            },
            {
              "id": "urn:narys:sir:record:6de81aa9967e4e43308cebf85b8f9d91ed6ec918313ce8604680e7238f7a0796",
              "sourceId": "urn:narys:sir:record:8db7e9b31a22c15d420e49d2dfce7b66d37ba3aa20edf83d79d6723a905bd272",
              "targetId": "urn:narys:sir:record:2a0cff7ec6e4287d9614dc6c9d45f743abf6cb9693373b654e822ce908478027",
              "transitionKind": "exception",
              "evidenceIds": [
                "urn:narys:sir:record:9ec8887d6e9e376844a839f5569e05c74bc10886d77b1f4415d199f628ac3abe"
              ],
              "edgeId": "edge:6990c5c2262ac71a81899b34abc55ade6dfa33b8b283156ea2118ffb5025d76b"
            },
            {
              "id": "urn:narys:sir:record:72d03c8453b8714ff1656cc19bcce05f75021b21af4bed381bf3ffcadd048076",
              "sourceId": "urn:narys:sir:record:5c5386c9fbd568b3cddd7c8ef0c3bb9ccdf5f55b65e6d9cf674fa8bea23db41a",
              "targetId": "urn:narys:sir:record:2a0cff7ec6e4287d9614dc6c9d45f743abf6cb9693373b654e822ce908478027",
              "transitionKind": "exception",
              "evidenceIds": [
                "urn:narys:sir:record:a65193ae5e0f75f3a55cf725214a60a3abe7ff96f8c059dc95aadc863b0649c6"
              ],
              "edgeId": "edge:e245fbf1d91a92cc65f9f2bc3379c1bfa93a69d3c139f737f3b2fd26409d4baf"
            },
            {
              "id": "urn:narys:sir:record:82b64ee6e2d3aee120a9803c59ddb8133f85a39538d9f895b354aaa0009ef8cb",
              "sourceId": "urn:narys:sir:record:df3cfecf70aa5762100160e73f48dcfedef43ad4c2f7964b776667079b68ea46",
              "targetId": "urn:narys:sir:record:5c5386c9fbd568b3cddd7c8ef0c3bb9ccdf5f55b65e6d9cf674fa8bea23db41a",
              "transitionKind": "normal",
              "evidenceIds": [
                "urn:narys:sir:record:1949538fab67b1c745f0b9a381fba382a88023fbd3be6cbec63cce0f756d9030"
              ]
            },
            {
              "id": "urn:narys:sir:record:940a99eb4571f4fca5d511c822f170a8c4e1d4872ea54a623089c5e14155c674",
              "sourceId": "urn:narys:sir:record:bad0d14f1c6da1f1dbb3cc253e96fd1e05caeff59bdfb41a7d80210209b57233",
              "targetId": "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d",
              "transitionKind": "normal",
              "evidenceIds": [
                "urn:narys:sir:record:51a1a52c22ee4c12c41aedf1a847c15ff9eb5954ec2ea0797290e1fe5684a4c5"
              ]
            },
            {
              "id": "urn:narys:sir:record:9bd71af5756794f0597fb5b96c6d11dce1652073dc71923ad17668c682c47303",
              "sourceId": "urn:narys:sir:record:5c5386c9fbd568b3cddd7c8ef0c3bb9ccdf5f55b65e6d9cf674fa8bea23db41a",
              "targetId": "urn:narys:sir:record:782bd53123c4d4ac932a2230f820e89578164c64c825a39c507e27ca50125223",
              "transitionKind": "normal",
              "evidenceIds": [
                "urn:narys:sir:record:a65193ae5e0f75f3a55cf725214a60a3abe7ff96f8c059dc95aadc863b0649c6"
              ]
            },
            {
              "id": "urn:narys:sir:record:ae21ae81f7286013075c60f5e92ac71a8f7438042f7ae560e53ecd3ea213b59f",
              "sourceId": "urn:narys:sir:record:07a846370cfee29e9b261dc1f746c49a08cc8b825efc97122e435989350152db",
              "targetId": "urn:narys:sir:record:df3cfecf70aa5762100160e73f48dcfedef43ad4c2f7964b776667079b68ea46",
              "transitionKind": "normal",
              "evidenceIds": [
                "urn:narys:sir:record:1bb1c11b404f52c16a131afa4a44a2de843ccfc80f38ea76b92d2a4498c3ba65"
              ]
            },
            {
              "id": "urn:narys:sir:record:afcf68ba6d4d96eba73cab24490f18f79923a4b89961fe9997c1c5ce03b6c757",
              "sourceId": "urn:narys:sir:record:2a743d769136fb2b38ad45a0a87d4d26e653c81f18aa58d5ca9de346c4ed1e75",
              "targetId": "urn:narys:sir:record:c894221bb033f50a544219ea0861a832b5d5f58f1f09eda39d3ca4d05c77b93b",
              "transitionKind": "normal",
              "evidenceIds": [
                "urn:narys:sir:record:fef8e6d267f0923f29efff5c3d13416fba1dd37370441830a3bd426bb373c6e0"
              ],
              "edgeId": "edge:287594bcf1eacc8ada6cc26ded14b0b9600c1a51ba8aa75c085425e03f3e60fc"
            },
            {
              "id": "urn:narys:sir:record:cb955f9a2ea5d231499d20ed22c3cec8f14c200e6959adf0045e91108be8e3a4",
              "sourceId": "urn:narys:sir:record:c894221bb033f50a544219ea0861a832b5d5f58f1f09eda39d3ca4d05c77b93b",
              "targetId": "urn:narys:sir:record:2a0cff7ec6e4287d9614dc6c9d45f743abf6cb9693373b654e822ce908478027",
              "transitionKind": "exception",
              "evidenceIds": [
                "urn:narys:sir:record:fcc45c4a523f3cc90a5badd78bb6f31c4b1f2226cd0537fb3b1835554d1c756f"
              ],
              "edgeId": "edge:6a79fe89cd51d365b203d8ab5d9190743c21dfa46e10704aa0b9892c00d9bd7a"
            },
            {
              "id": "urn:narys:sir:record:ce3cb49f7491de86cb67dd46555d47cdaaa3fc2c600365789bd35d5abdad85f5",
              "sourceId": "urn:narys:sir:record:c894221bb033f50a544219ea0861a832b5d5f58f1f09eda39d3ca4d05c77b93b",
              "targetId": "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
              "transitionKind": "normal",
              "evidenceIds": [
                "urn:narys:sir:record:fcc45c4a523f3cc90a5badd78bb6f31c4b1f2226cd0537fb3b1835554d1c756f"
              ]
            },
            {
              "id": "urn:narys:sir:record:d257fcc38459b5180ab6f8b0564e6bdf943c06770587eac9c99029df50aa3d82",
              "sourceId": "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
              "targetId": "urn:narys:sir:record:2a0cff7ec6e4287d9614dc6c9d45f743abf6cb9693373b654e822ce908478027",
              "transitionKind": "throw",
              "evidenceIds": [
                "urn:narys:sir:record:fef8e6d267f0923f29efff5c3d13416fba1dd37370441830a3bd426bb373c6e0"
              ],
              "edgeId": "edge:e4980ccf37b45fc7cd39d4a5bc24eba2f781d806067932a26d185b4ed4361c43"
            },
            {
              "id": "urn:narys:sir:record:e94ef75b2af366e59dced87b89e8add3e666044fa9e7ea0652747c19b8f1dafc",
              "sourceId": "urn:narys:sir:record:782bd53123c4d4ac932a2230f820e89578164c64c825a39c507e27ca50125223",
              "targetId": "urn:narys:sir:record:2a0cff7ec6e4287d9614dc6c9d45f743abf6cb9693373b654e822ce908478027",
              "transitionKind": "exception",
              "evidenceIds": [
                "urn:narys:sir:record:fd1efb8ea179469d56c6e66162c75ef62b7cc03a4e287c6364bb5b61f9cf57a5"
              ],
              "edgeId": "edge:6e39375dee29390eac8617d1c58a20037f380673425a9dcc76117631be635eb7"
            },
            {
              "id": "urn:narys:sir:record:ed33a6579fc007d74f62ff276ae7edc390d90e9c788ad4a7f0411657b0fc1a7a",
              "sourceId": "urn:narys:sir:record:07a846370cfee29e9b261dc1f746c49a08cc8b825efc97122e435989350152db",
              "targetId": "urn:narys:sir:record:2a0cff7ec6e4287d9614dc6c9d45f743abf6cb9693373b654e822ce908478027",
              "transitionKind": "exception",
              "evidenceIds": [
                "urn:narys:sir:record:1bb1c11b404f52c16a131afa4a44a2de843ccfc80f38ea76b92d2a4498c3ba65"
              ],
              "edgeId": "edge:be1932a5fb408dc8167f059b1acdb5c670cb2cb6017b8d03210b4b74966e4274"
            },
            {
              "id": "urn:narys:sir:record:fb78ad3b49e7d85e6f2798a240085725be86b70f0c0a147f08d2e404e62da42b",
              "sourceId": "urn:narys:sir:record:8db7e9b31a22c15d420e49d2dfce7b66d37ba3aa20edf83d79d6723a905bd272",
              "targetId": "urn:narys:sir:record:07a846370cfee29e9b261dc1f746c49a08cc8b825efc97122e435989350152db",
              "transitionKind": "normal",
              "evidenceIds": [
                "urn:narys:sir:record:9ec8887d6e9e376844a839f5569e05c74bc10886d77b1f4415d199f628ac3abe"
              ]
            }
          ],
          "transitions": [
            {
              "source": "node:4c4fc45a122b9d8d2e8ca3718bc43171c2aa06e1c02fed2ff0d3eae835693a57",
              "target": "node:4e5c25ebc62073b8f49f2b779f065c8fb17411b6c85c3d03f1c24679d82e79f2",
              "kind": "true",
              "witness": "urn:narys:sir:record:549806f500c90cd9dc34ee2ddefa2a61d2f96cef665a59a5bce600757f37b783"
            },
            {
              "source": "node:d3e6cd01b2e6388616852f03df29bb7d41c952f2d0c6bd08cdb1e4b3c3be918e",
              "target": "node:4c4fc45a122b9d8d2e8ca3718bc43171c2aa06e1c02fed2ff0d3eae835693a57",
              "kind": "normal",
              "witness": "urn:narys:sir:record:23699d25f870bee31de1bfb02e7c703a3ca67859fe7dcbd1bcd25b5a100cd654"
            },
            {
              "source": "node:4c4fc45a122b9d8d2e8ca3718bc43171c2aa06e1c02fed2ff0d3eae835693a57",
              "target": "node:9de853b32b716b46ec164a13f11045c3d34d08cc7459bb92e73f0ce4fb34c368",
              "kind": "false",
              "witness": "urn:narys:sir:record:03b60fc9a000db4408b42ee0304a59071581e5ee1159d478a55326b0b1ec1000"
            }
          ]
        }
      }
    ],
    [
      {
        "node": {
          "id": "node:0018214dfc28bebd4eebc3d0f8a8ce8580f8a9fb3d0ec757d905dc6d7d8a09a7",
          "identity": "primary",
          "kind": "Operation",
          "recordKind": "Operation",
          "variant": "operation",
          "primaryId": "urn:narys:sir:record:cba0afa584dfa2d4819047e849d0c65c542bc8243a8b1ab419702780f4c82d6c",
          "label": "Create task",
          "labelBasis": "descriptive-name",
          "mode": "leaf",
          "represented": {
            "kind": "inline",
            "ids": [
              "urn:narys:sir:record:cba0afa584dfa2d4819047e849d0c65c542bc8243a8b1ab419702780f4c82d6c"
            ]
          },
          "endpointMembers": {
            "kind": "inline",
            "ids": [
              "urn:narys:sir:record:cba0afa584dfa2d4819047e849d0c65c542bc8243a8b1ab419702780f4c82d6c"
            ]
          },
          "contributingRecordIds": [],
          "membershipSupportIds": [
            "urn:narys:sir:association:0dc66ba3b12e12ec4b78b9c58daf014ef674b9e1d0c22b0256705930f797949a"
          ],
          "facets": [],
          "supportBases": [
            "fixture"
          ],
          "roles": [],
          "navigation": [
            {
              "kind": "open-focus",
              "anchorId": "urn:narys:sir:record:cba0afa584dfa2d4819047e849d0c65c542bc8243a8b1ab419702780f4c82d6c",
              "lens": "implementations",
              "perspective": "architecture",
              "detail": "detailed"
            }
          ],
          "disclosures": []
        },
        "detail": "POST",
        "children": [
          {
            "node": {
              "id": "node:ff9884e7ceb435b3da08804bd0d25934e3b273e3380b69becafdbef19c463db3",
              "identity": "primary",
              "kind": "Action",
              "recordKind": "Assignment",
              "variant": "assignment",
              "primaryId": "urn:narys:sir:record:05d4027d10097a9d1a9645b5016c3835475380310e5d0d36430fc857eb05ead6",
              "label": "Assignment",
              "labelBasis": "registered-kind",
              "mode": "collapsed",
              "represented": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:05d4027d10097a9d1a9645b5016c3835475380310e5d0d36430fc857eb05ead6",
                  "urn:narys:sir:record:2aefd7a4defd117d824c3c9c571bcc6fbe5432bcc05499b45b07eef60f5dbdc4",
                  "urn:narys:sir:record:5f255e22c6af0f92c96acd4c92237816c20f3b8368f97cfcc8b09bbc278e0f1f",
                  "urn:narys:sir:record:7e3be3715020d1172f253f1fe10cac4d7bef9ef24a825408f64a86cba7d7d2d3",
                  "urn:narys:sir:record:98e3a7c2e436cf97ead7e0e463cae3639c775158b4ea11ef21213e6180b93d55",
                  "urn:narys:sir:record:aa7f5c6053321196816d2dce4c579755b88c746a0c0dcdd99ff462f444131223"
                ]
              },
              "endpointMembers": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:05d4027d10097a9d1a9645b5016c3835475380310e5d0d36430fc857eb05ead6",
                  "urn:narys:sir:record:2aefd7a4defd117d824c3c9c571bcc6fbe5432bcc05499b45b07eef60f5dbdc4",
                  "urn:narys:sir:record:5f255e22c6af0f92c96acd4c92237816c20f3b8368f97cfcc8b09bbc278e0f1f",
                  "urn:narys:sir:record:7e3be3715020d1172f253f1fe10cac4d7bef9ef24a825408f64a86cba7d7d2d3",
                  "urn:narys:sir:record:98e3a7c2e436cf97ead7e0e463cae3639c775158b4ea11ef21213e6180b93d55",
                  "urn:narys:sir:record:aa7f5c6053321196816d2dce4c579755b88c746a0c0dcdd99ff462f444131223"
                ]
              },
              "contributingRecordIds": [],
              "membershipSupportIds": [],
              "facets": [],
              "supportBases": [
                "deterministic"
              ],
              "roles": [],
              "navigation": [
                {
                  "kind": "open-focus",
                  "anchorId": "urn:narys:sir:record:05d4027d10097a9d1a9645b5016c3835475380310e5d0d36430fc857eb05ead6",
                  "lens": "behaviour",
                  "perspective": "behaviour",
                  "detail": "detailed"
                },
                {
                  "kind": "expand-inline",
                  "anchorId": "urn:narys:sir:record:05d4027d10097a9d1a9645b5016c3835475380310e5d0d36430fc857eb05ead6",
                  "lens": "behaviour"
                }
              ],
              "disclosures": [
                {
                  "reason": "opaque-interior",
                  "subjectId": "urn:narys:sir:record:05d4027d10097a9d1a9645b5016c3835475380310e5d0d36430fc857eb05ead6"
                }
              ]
            },
            "label": "Initialize input"
          },
          {
            "node": {
              "id": "node:f4286614c5ea3692f1eb19d58a348e2368c903f7335ab36163f5ca768d7566f9",
              "identity": "primary",
              "kind": "Decision",
              "recordKind": "Decision",
              "variant": "decision",
              "primaryId": "urn:narys:sir:record:f9d93b705fa9dd891704d1aae0ac635cf479d4031313d03fdd852a28eacccd64",
              "label": "Decision",
              "labelBasis": "registered-kind",
              "mode": "collapsed",
              "represented": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:2ecdab5cee3a83c7b2b9f2e66196ae3be3a4a8db1ca09e4caba6ad976b6ff651",
                  "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286",
                  "urn:narys:sir:record:94d7ddab0b261e8406b46d89fd85f079e34d69f63ca8c37cea3d4bd03562cc8b",
                  "urn:narys:sir:record:b128884f8b2ac931ee653df6d564a3c2b2b7bc400a0da42c8863e504fed1f86c",
                  "urn:narys:sir:record:b2da397546cb4c517a7486b955106f2b32ef72c28234d625ed79f90239a77ba1",
                  "urn:narys:sir:record:f270342c773dc10ae209e8284d0dd4efde45bf91956d2c6271ccf1694acdf1f1",
                  "urn:narys:sir:record:f4f1673be8cf139a810e84614ed031f1f48da793e25685974062a99892a4f86f",
                  "urn:narys:sir:record:f9d93b705fa9dd891704d1aae0ac635cf479d4031313d03fdd852a28eacccd64"
                ]
              },
              "endpointMembers": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:2ecdab5cee3a83c7b2b9f2e66196ae3be3a4a8db1ca09e4caba6ad976b6ff651",
                  "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286",
                  "urn:narys:sir:record:94d7ddab0b261e8406b46d89fd85f079e34d69f63ca8c37cea3d4bd03562cc8b",
                  "urn:narys:sir:record:b128884f8b2ac931ee653df6d564a3c2b2b7bc400a0da42c8863e504fed1f86c",
                  "urn:narys:sir:record:b2da397546cb4c517a7486b955106f2b32ef72c28234d625ed79f90239a77ba1",
                  "urn:narys:sir:record:f270342c773dc10ae209e8284d0dd4efde45bf91956d2c6271ccf1694acdf1f1",
                  "urn:narys:sir:record:f4f1673be8cf139a810e84614ed031f1f48da793e25685974062a99892a4f86f",
                  "urn:narys:sir:record:f9d93b705fa9dd891704d1aae0ac635cf479d4031313d03fdd852a28eacccd64"
                ]
              },
              "contributingRecordIds": [],
              "membershipSupportIds": [],
              "facets": [],
              "supportBases": [
                "deterministic"
              ],
              "roles": [],
              "navigation": [
                {
                  "kind": "open-focus",
                  "anchorId": "urn:narys:sir:record:f9d93b705fa9dd891704d1aae0ac635cf479d4031313d03fdd852a28eacccd64",
                  "lens": "behaviour",
                  "perspective": "behaviour",
                  "detail": "detailed"
                },
                {
                  "kind": "expand-inline",
                  "anchorId": "urn:narys:sir:record:f9d93b705fa9dd891704d1aae0ac635cf479d4031313d03fdd852a28eacccd64",
                  "lens": "behaviour"
                }
              ],
              "disclosures": [
                {
                  "reason": "opaque-interior",
                  "subjectId": "urn:narys:sir:record:f9d93b705fa9dd891704d1aae0ac635cf479d4031313d03fdd852a28eacccd64"
                }
              ]
            },
            "label": "Check condition",
            "branch": {
              "regionId": "node:f272128bd450feb0aa7708402fbc94634e6b9fbd6c8cfe1709a8f9ac008a1d68",
              "steps": [
                {
                  "node": {
                    "id": "node:b9f51b14a7aa0a5600f3b771b06bd508fa0b15163704019f4cbb13dac6ef8410",
                    "identity": "primary",
                    "kind": "ControlTransfer",
                    "recordKind": "Return",
                    "variant": "return",
                    "primaryId": "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286",
                    "label": "Return",
                    "labelBasis": "registered-kind",
                    "mode": "collapsed",
                    "represented": {
                      "kind": "inline",
                      "ids": [
                        "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286",
                        "urn:narys:sir:record:94d7ddab0b261e8406b46d89fd85f079e34d69f63ca8c37cea3d4bd03562cc8b"
                      ]
                    },
                    "endpointMembers": {
                      "kind": "inline",
                      "ids": [
                        "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286",
                        "urn:narys:sir:record:94d7ddab0b261e8406b46d89fd85f079e34d69f63ca8c37cea3d4bd03562cc8b"
                      ]
                    },
                    "contributingRecordIds": [],
                    "membershipSupportIds": [],
                    "facets": [],
                    "supportBases": [
                      "deterministic"
                    ],
                    "roles": [],
                    "navigation": [
                      {
                        "kind": "open-focus",
                        "anchorId": "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286",
                        "lens": "behaviour",
                        "perspective": "behaviour",
                        "detail": "detailed"
                      },
                      {
                        "kind": "expand-inline",
                        "anchorId": "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286",
                        "lens": "behaviour"
                      }
                    ],
                    "disclosures": [
                      {
                        "reason": "opaque-interior",
                        "subjectId": "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286"
                      }
                    ],
                    "parentNodeId": "node:f272128bd450feb0aa7708402fbc94634e6b9fbd6c8cfe1709a8f9ac008a1d68"
                  },
                  "label": "Return HTTP 400"
                }
              ]
            }
          },
          {
            "node": {
              "id": "node:fd5bb5b966497adf3dd8851d6320177e590aa108868e65acce16e1824e2dd60a",
              "identity": "primary",
              "kind": "ControlTransfer",
              "recordKind": "Return",
              "variant": "return",
              "primaryId": "urn:narys:sir:record:72969c2944c6a8cde0cb139abfac28bbf90401012b5adec6d16a700ba77537ca",
              "label": "Return",
              "labelBasis": "registered-kind",
              "mode": "collapsed",
              "represented": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:08ab75d545f8d6fe8f7a1a523d70c28452c895decefa5cf6818b04cdfd75a09a",
                  "urn:narys:sir:record:11f3778c36a63e8d75bda6d39646c7d401ec60da2c74a0fce8f822d4e509ffd3",
                  "urn:narys:sir:record:42ff7ba62d56092134579bbe3e5d582f43c1be44af743698d0bcdf1f68581f1b",
                  "urn:narys:sir:record:45a4d393a292b55bc4b9b42d491792733a56b582cdb956db6b0a887b9b73d018",
                  "urn:narys:sir:record:70c0e0005f10832bff102ae11d116b34e4d4f747168469b06eaac5d930a88797",
                  "urn:narys:sir:record:72969c2944c6a8cde0cb139abfac28bbf90401012b5adec6d16a700ba77537ca",
                  "urn:narys:sir:record:b8cb604188c2acb3b02906fcd8b0b712e46d6bddac3148d40a796aabe8c8a05f",
                  "urn:narys:sir:record:d402439215c1bf472a192cb623881d64922aa10de5d418c96e0e69cb679589bd",
                  "urn:narys:sir:record:deb122f7fa5470e31fcdaca893ecef905c39a093a33136deab3cc204976ff8f0"
                ]
              },
              "endpointMembers": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:08ab75d545f8d6fe8f7a1a523d70c28452c895decefa5cf6818b04cdfd75a09a",
                  "urn:narys:sir:record:11f3778c36a63e8d75bda6d39646c7d401ec60da2c74a0fce8f822d4e509ffd3",
                  "urn:narys:sir:record:42ff7ba62d56092134579bbe3e5d582f43c1be44af743698d0bcdf1f68581f1b",
                  "urn:narys:sir:record:45a4d393a292b55bc4b9b42d491792733a56b582cdb956db6b0a887b9b73d018",
                  "urn:narys:sir:record:70c0e0005f10832bff102ae11d116b34e4d4f747168469b06eaac5d930a88797",
                  "urn:narys:sir:record:72969c2944c6a8cde0cb139abfac28bbf90401012b5adec6d16a700ba77537ca",
                  "urn:narys:sir:record:b8cb604188c2acb3b02906fcd8b0b712e46d6bddac3148d40a796aabe8c8a05f",
                  "urn:narys:sir:record:d402439215c1bf472a192cb623881d64922aa10de5d418c96e0e69cb679589bd",
                  "urn:narys:sir:record:deb122f7fa5470e31fcdaca893ecef905c39a093a33136deab3cc204976ff8f0"
                ]
              },
              "contributingRecordIds": [],
              "membershipSupportIds": [],
              "facets": [],
              "supportBases": [
                "deterministic"
              ],
              "roles": [],
              "navigation": [
                {
                  "kind": "open-focus",
                  "anchorId": "urn:narys:sir:record:72969c2944c6a8cde0cb139abfac28bbf90401012b5adec6d16a700ba77537ca",
                  "lens": "behaviour",
                  "perspective": "behaviour",
                  "detail": "detailed"
                },
                {
                  "kind": "expand-inline",
                  "anchorId": "urn:narys:sir:record:72969c2944c6a8cde0cb139abfac28bbf90401012b5adec6d16a700ba77537ca",
                  "lens": "behaviour"
                }
              ],
              "disclosures": [
                {
                  "reason": "opaque-interior",
                  "subjectId": "urn:narys:sir:record:72969c2944c6a8cde0cb139abfac28bbf90401012b5adec6d16a700ba77537ca"
                }
              ]
            },
            "label": "Return HTTP 201",
            "children": [
              {
                "node": {
                  "id": "node:811270adc862706f221eed6b587002d9e9fb2cbabfb28661cceed453e97f742c",
                  "identity": "primary",
                  "kind": "Action",
                  "recordKind": "Assignment",
                  "variant": "assignment",
                  "primaryId": "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6",
                  "label": "Assignment",
                  "labelBasis": "registered-kind",
                  "mode": "collapsed",
                  "represented": {
                    "kind": "inline",
                    "ids": [
                      "urn:narys:sir:record:221841d46a0379a86ef0fb19e2d993f1b429ac56a0ffea6028985ca1a90faba6",
                      "urn:narys:sir:record:418a6bc03be98ba718fe2e04d5df647cc36a511ed895e13e683879d74f6686b0",
                      "urn:narys:sir:record:b4e63473fd458cb047dcb7a2b168360fa0e7c4478291c028bb22154942c7623b",
                      "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6",
                      "urn:narys:sir:record:cbd13f88cbb4ff7bb89b1280536dacb460b9d38d678eb425969874c155ed9646"
                    ]
                  },
                  "endpointMembers": {
                    "kind": "inline",
                    "ids": [
                      "urn:narys:sir:record:221841d46a0379a86ef0fb19e2d993f1b429ac56a0ffea6028985ca1a90faba6",
                      "urn:narys:sir:record:418a6bc03be98ba718fe2e04d5df647cc36a511ed895e13e683879d74f6686b0",
                      "urn:narys:sir:record:b4e63473fd458cb047dcb7a2b168360fa0e7c4478291c028bb22154942c7623b",
                      "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6",
                      "urn:narys:sir:record:cbd13f88cbb4ff7bb89b1280536dacb460b9d38d678eb425969874c155ed9646"
                    ]
                  },
                  "contributingRecordIds": [],
                  "membershipSupportIds": [],
                  "facets": [],
                  "supportBases": [
                    "deterministic"
                  ],
                  "roles": [],
                  "navigation": [
                    {
                      "kind": "open-focus",
                      "anchorId": "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6",
                      "lens": "behaviour",
                      "perspective": "behaviour",
                      "detail": "detailed"
                    },
                    {
                      "kind": "expand-inline",
                      "anchorId": "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6",
                      "lens": "behaviour"
                    }
                  ],
                  "disclosures": [
                    {
                      "reason": "opaque-interior",
                      "subjectId": "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6"
                    }
                  ]
                },
                "label": "Call repository.create"
              },
              {
                "node": {
                  "id": "node:dea77eda9080d103264f925654f5dfd4c64c7c3a22cdad406f9928e02385e061",
                  "identity": "primary",
                  "kind": "ControlTransfer",
                  "recordKind": "Return",
                  "variant": "return",
                  "primaryId": "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d",
                  "label": "Return",
                  "labelBasis": "registered-kind",
                  "mode": "collapsed",
                  "represented": {
                    "kind": "inline",
                    "ids": [
                      "urn:narys:sir:record:494b08287f223e33e60fff58cce5b09a347340f01ddbae97eb3bbdeb065c8fca",
                      "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d",
                      "urn:narys:sir:record:7ecbb8e5f77ad000ec29b48827256c3e20f5c2b61d064a7bee0ecdb7c036f640"
                    ]
                  },
                  "endpointMembers": {
                    "kind": "inline",
                    "ids": [
                      "urn:narys:sir:record:494b08287f223e33e60fff58cce5b09a347340f01ddbae97eb3bbdeb065c8fca",
                      "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d",
                      "urn:narys:sir:record:7ecbb8e5f77ad000ec29b48827256c3e20f5c2b61d064a7bee0ecdb7c036f640"
                    ]
                  },
                  "contributingRecordIds": [],
                  "membershipSupportIds": [],
                  "facets": [],
                  "supportBases": [
                    "deterministic"
                  ],
                  "roles": [],
                  "navigation": [
                    {
                      "kind": "open-focus",
                      "anchorId": "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d",
                      "lens": "behaviour",
                      "perspective": "behaviour",
                      "detail": "detailed"
                    },
                    {
                      "kind": "expand-inline",
                      "anchorId": "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d",
                      "lens": "behaviour"
                    }
                  ],
                  "disclosures": [
                    {
                      "reason": "opaque-interior",
                      "subjectId": "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d"
                    }
                  ]
                },
                "label": "Return result of task.fields"
              }
            ],
            "flow": {
              "sceneId": "scene:3365c99dac1207f38f795ea60e00d33461770c0432f18e0e4a8e56bde4687af6",
              "coverage": {
                "analysis": "behavior",
                "gapIds": [],
                "status": "complete",
                "subjectId": "urn:narys:sir:record:d9b624980f60d67657988630a86dd70d3d44caba2476d1c9cb8937e3ddba0ec4"
              },
              "limitations": [],
              "inventory": [
                {
                  "id": "urn:narys:sir:record:0b15eacc3cf028eb3968f3eba9f40e8f692d7143b0147f11545373ed5815ef51",
                  "sourceId": "urn:narys:sir:record:418a6bc03be98ba718fe2e04d5df647cc36a511ed895e13e683879d74f6686b0",
                  "targetId": "urn:narys:sir:record:221841d46a0379a86ef0fb19e2d993f1b429ac56a0ffea6028985ca1a90faba6",
                  "transitionKind": "normal",
                  "evidenceIds": [
                    "urn:narys:sir:record:a5314dbdb9eadc8e827f963d9cafca39f76232b93710e21233e4702fe7255baa"
                  ]
                },
                {
                  "id": "urn:narys:sir:record:31df5c7bd056df86248d6d54ed54ea5605c81c74fbe19692930e0c281e1c7da4",
                  "sourceId": "urn:narys:sir:record:b4e63473fd458cb047dcb7a2b168360fa0e7c4478291c028bb22154942c7623b",
                  "targetId": "urn:narys:sir:record:418a6bc03be98ba718fe2e04d5df647cc36a511ed895e13e683879d74f6686b0",
                  "transitionKind": "normal",
                  "evidenceIds": [
                    "urn:narys:sir:record:93aed6f192dbfb25a88c1370c5a3ee5b5217712f09d61d810c04e466fb2fed5f"
                  ]
                },
                {
                  "id": "urn:narys:sir:record:4556d9258458266930e21d5cac3ba7369f294098a277cba6f677dea12cc8b909",
                  "sourceId": "urn:narys:sir:record:221841d46a0379a86ef0fb19e2d993f1b429ac56a0ffea6028985ca1a90faba6",
                  "targetId": "urn:narys:sir:record:cb93838e2d2bdb5fa5a89e6cc3cbfd77a281798d165edd0f6de0c3c8b3ccfa14",
                  "transitionKind": "exception",
                  "evidenceIds": [
                    "urn:narys:sir:record:3a20c2437c892645c7188ec64139a5e0fe1a8a3eaf4df681aa7c5c3a7a3f2792"
                  ],
                  "edgeId": "edge:21063db5e4996cbc7d5828289f734f07542078e408827f095eb835dcca6976c5"
                },
                {
                  "id": "urn:narys:sir:record:528483ad44375608eae0128f8880aeb10f1b5d8c0bb8418f1a9883e0a82a672c",
                  "sourceId": "urn:narys:sir:record:7ecbb8e5f77ad000ec29b48827256c3e20f5c2b61d064a7bee0ecdb7c036f640",
                  "targetId": "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d",
                  "transitionKind": "normal",
                  "evidenceIds": [
                    "urn:narys:sir:record:cb37b15235e532e08c80222a1c6d76bfcb6aa633248ec04f671dbf232c3b2c67"
                  ]
                },
                {
                  "id": "urn:narys:sir:record:5d7ede1864ff8e87b8170cd66b8ff643989ed39ed7f198f953e475f6f5423858",
                  "sourceId": "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d",
                  "targetId": "urn:narys:sir:record:0f5ad9151b1f3b4e2e080f961905ca25a9f31c0d7188ec27fc670e01cdc66409",
                  "transitionKind": "return",
                  "evidenceIds": [
                    "urn:narys:sir:record:0752a489164440433375514e09a1bb2a3296fde992e4994b5765176c2f23a120"
                  ],
                  "edgeId": "edge:5e65b0563632110a469c1a9d4cb3c14b409ac0c2bb25e0a81b9f7192618ffe53"
                },
                {
                  "id": "urn:narys:sir:record:61a3adbfb91f19994605cc01f1d4169799bb39290b1d3cca362265e866757a4a",
                  "sourceId": "urn:narys:sir:record:b4e63473fd458cb047dcb7a2b168360fa0e7c4478291c028bb22154942c7623b",
                  "targetId": "urn:narys:sir:record:cb93838e2d2bdb5fa5a89e6cc3cbfd77a281798d165edd0f6de0c3c8b3ccfa14",
                  "transitionKind": "exception",
                  "evidenceIds": [
                    "urn:narys:sir:record:93aed6f192dbfb25a88c1370c5a3ee5b5217712f09d61d810c04e466fb2fed5f"
                  ],
                  "edgeId": "edge:f388a70f3c1a34955d07200c328bde24500a366405931858440b293320f9717e"
                },
                {
                  "id": "urn:narys:sir:record:8217ef0a101d7c00286855dc41876d02991c0b86ad281fb67c79e51a2bc7f36b",
                  "sourceId": "urn:narys:sir:record:f2803abd0891c7b52c0e111cf3b7ef1b9a237edb9cb4d51e60a6a62e8a07e0b1",
                  "targetId": "urn:narys:sir:record:cbd13f88cbb4ff7bb89b1280536dacb460b9d38d678eb425969874c155ed9646",
                  "transitionKind": "normal",
                  "evidenceIds": [
                    "urn:narys:sir:record:e6f7d9849783587f41910bc60cd1a64b545cd0d3503936e90a9c7f2f5aee1873"
                  ],
                  "edgeId": "edge:093667683a4faea0f7babf97e8c942764bf062fb1788304adba8803e9ecd0813"
                },
                {
                  "id": "urn:narys:sir:record:bb50b5e1bd27b88ed5aad86f848ad075cd832342d0ec70a56d20ee9fc496445b",
                  "sourceId": "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6",
                  "targetId": "urn:narys:sir:record:494b08287f223e33e60fff58cce5b09a347340f01ddbae97eb3bbdeb065c8fca",
                  "transitionKind": "normal",
                  "evidenceIds": [
                    "urn:narys:sir:record:59424ccd714c720f196a5a22fbceef9dc8a5f5a289df5a357e25d760429e9d27"
                  ],
                  "edgeId": "edge:f3b5ff722c7db654d8db106776bd55fde7d8cabd99dba21363edfe6e52325606"
                },
                {
                  "id": "urn:narys:sir:record:bfaac9dacc0ef50e186ddc14ced3aab69dbcf283d74ba8331df98b8b400e3b6b",
                  "sourceId": "urn:narys:sir:record:cbd13f88cbb4ff7bb89b1280536dacb460b9d38d678eb425969874c155ed9646",
                  "targetId": "urn:narys:sir:record:cb93838e2d2bdb5fa5a89e6cc3cbfd77a281798d165edd0f6de0c3c8b3ccfa14",
                  "transitionKind": "exception",
                  "evidenceIds": [
                    "urn:narys:sir:record:e6f7d9849783587f41910bc60cd1a64b545cd0d3503936e90a9c7f2f5aee1873"
                  ],
                  "edgeId": "edge:2594721111d7592992a0418f5d99ece4667f653f41a9c882f91117de5ca4b1e4"
                },
                {
                  "id": "urn:narys:sir:record:c3e326a6807ec64d3a2aef3d27f6e57af121b041f3e369e18723cc7cf884812a",
                  "sourceId": "urn:narys:sir:record:494b08287f223e33e60fff58cce5b09a347340f01ddbae97eb3bbdeb065c8fca",
                  "targetId": "urn:narys:sir:record:cb93838e2d2bdb5fa5a89e6cc3cbfd77a281798d165edd0f6de0c3c8b3ccfa14",
                  "transitionKind": "exception",
                  "evidenceIds": [
                    "urn:narys:sir:record:0b446707154c055f5d6e10139536d291e46651d764b7d0797486f505c5f97187"
                  ],
                  "edgeId": "edge:84e65da2dd27e51facd9166525316fc3d91cb727760979686000fba3a5d7312e"
                },
                {
                  "id": "urn:narys:sir:record:cec417e280ccf26c7aa3141838e89ab846cc67655938ee6e91f6e1d871160739",
                  "sourceId": "urn:narys:sir:record:221841d46a0379a86ef0fb19e2d993f1b429ac56a0ffea6028985ca1a90faba6",
                  "targetId": "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6",
                  "transitionKind": "normal",
                  "evidenceIds": [
                    "urn:narys:sir:record:3a20c2437c892645c7188ec64139a5e0fe1a8a3eaf4df681aa7c5c3a7a3f2792"
                  ]
                },
                {
                  "id": "urn:narys:sir:record:d24e04d42424222996e5ed4c4767d5c83c4201bfac6e5e764b5d1ed47202190f",
                  "sourceId": "urn:narys:sir:record:418a6bc03be98ba718fe2e04d5df647cc36a511ed895e13e683879d74f6686b0",
                  "targetId": "urn:narys:sir:record:cb93838e2d2bdb5fa5a89e6cc3cbfd77a281798d165edd0f6de0c3c8b3ccfa14",
                  "transitionKind": "exception",
                  "evidenceIds": [
                    "urn:narys:sir:record:a5314dbdb9eadc8e827f963d9cafca39f76232b93710e21233e4702fe7255baa"
                  ],
                  "edgeId": "edge:42aa6aa6d512e27f6b1039d0bec56d96fc6c8f8aaee18c5e3e5722a554132de4"
                },
                {
                  "id": "urn:narys:sir:record:e5262620c8a4eded7e38fba3286189ddbc3f753ac8b210e41f94cebfb09daa4b",
                  "sourceId": "urn:narys:sir:record:7ecbb8e5f77ad000ec29b48827256c3e20f5c2b61d064a7bee0ecdb7c036f640",
                  "targetId": "urn:narys:sir:record:cb93838e2d2bdb5fa5a89e6cc3cbfd77a281798d165edd0f6de0c3c8b3ccfa14",
                  "transitionKind": "exception",
                  "evidenceIds": [
                    "urn:narys:sir:record:cb37b15235e532e08c80222a1c6d76bfcb6aa633248ec04f671dbf232c3b2c67"
                  ],
                  "edgeId": "edge:8b1e4fbe3faa64f73077f67cac5dba83cd6bd594c53c8e6a9a7afd6656a63030"
                },
                {
                  "id": "urn:narys:sir:record:ed5181428d67e094cde34f69a1aa06a6749ba978053a4db8512173e44108dc0a",
                  "sourceId": "urn:narys:sir:record:cbd13f88cbb4ff7bb89b1280536dacb460b9d38d678eb425969874c155ed9646",
                  "targetId": "urn:narys:sir:record:b4e63473fd458cb047dcb7a2b168360fa0e7c4478291c028bb22154942c7623b",
                  "transitionKind": "normal",
                  "evidenceIds": [
                    "urn:narys:sir:record:e6f7d9849783587f41910bc60cd1a64b545cd0d3503936e90a9c7f2f5aee1873"
                  ]
                },
                {
                  "id": "urn:narys:sir:record:f2c3cccd2d4757e9ae1070158f1951db608bca5aa337eda3f143168f98a67c80",
                  "sourceId": "urn:narys:sir:record:494b08287f223e33e60fff58cce5b09a347340f01ddbae97eb3bbdeb065c8fca",
                  "targetId": "urn:narys:sir:record:7ecbb8e5f77ad000ec29b48827256c3e20f5c2b61d064a7bee0ecdb7c036f640",
                  "transitionKind": "normal",
                  "evidenceIds": [
                    "urn:narys:sir:record:0b446707154c055f5d6e10139536d291e46651d764b7d0797486f505c5f97187"
                  ]
                }
              ],
              "transitions": [
                {
                  "source": "node:811270adc862706f221eed6b587002d9e9fb2cbabfb28661cceed453e97f742c",
                  "target": "node:dea77eda9080d103264f925654f5dfd4c64c7c3a22cdad406f9928e02385e061",
                  "kind": "normal",
                  "witness": "urn:narys:sir:record:bb50b5e1bd27b88ed5aad86f848ad075cd832342d0ec70a56d20ee9fc496445b"
                }
              ]
            },
            "detail": "tasks.create"
          }
        ],
        "flow": {
          "sceneId": "scene:04928a0cfbea4c44308f85c9f8b86c59c8f7f008c1937c4f93c32fa05ce869a6",
          "coverage": {
            "analysis": "behavior",
            "gapIds": [
              "urn:narys:sir:record:6d3938730ff43a183bd7b6bba0192d094e7ce408df00439d45bb562f43a825f2"
            ],
            "status": "partial",
            "subjectId": "urn:narys:sir:record:459dbd32b283595dc488e8c0a95b801e43faa04985331c59074aa152fa692432"
          },
          "limitations": [
            {
              "analysis": "behavior",
              "gapIds": [
                "urn:narys:sir:record:6d3938730ff43a183bd7b6bba0192d094e7ce408df00439d45bb562f43a825f2"
              ],
              "status": "partial",
              "subjectId": "urn:narys:sir:record:459dbd32b283595dc488e8c0a95b801e43faa04985331c59074aa152fa692432",
              "subjectKind": "Callable"
            }
          ],
          "inventory": [],
          "transitions": []
        }
      }
    ],
    [
      {
        "node": {
          "id": "node:981854e2e278e3459d0cd7e3a33685479d790aedd7ae4f47294a8d1199f3c3fd",
          "identity": "primary",
          "kind": "Resource",
          "recordKind": "DataResource",
          "variant": "data-resource",
          "primaryId": "urn:narys:sir:record:d6a9bdaa0bbe4efed4771c9261d6942aa5890e7cb76e3fd53d888ea13e05de70",
          "label": "Database",
          "labelBasis": "descriptive-name",
          "mode": "leaf",
          "represented": {
            "kind": "inline",
            "ids": [
              "urn:narys:sir:record:d6a9bdaa0bbe4efed4771c9261d6942aa5890e7cb76e3fd53d888ea13e05de70"
            ]
          },
          "endpointMembers": {
            "kind": "inline",
            "ids": [
              "urn:narys:sir:record:d6a9bdaa0bbe4efed4771c9261d6942aa5890e7cb76e3fd53d888ea13e05de70"
            ]
          },
          "contributingRecordIds": [],
          "membershipSupportIds": [
            "urn:narys:sir:association:89b5a5197adc871a89b213fe1fc0b05ffcbb0374f007f20845bd00e6b97ab1e1"
          ],
          "facets": [],
          "supportBases": [
            "fixture"
          ],
          "roles": [],
          "navigation": [
            {
              "kind": "open-focus",
              "anchorId": "urn:narys:sir:record:d6a9bdaa0bbe4efed4771c9261d6942aa5890e7cb76e3fd53d888ea13e05de70",
              "lens": "structure",
              "perspective": "architecture",
              "detail": "overview"
            },
            {
              "kind": "expand-inline",
              "anchorId": "urn:narys:sir:record:d6a9bdaa0bbe4efed4771c9261d6942aa5890e7cb76e3fd53d888ea13e05de70",
              "lens": "structure"
            }
          ],
          "disclosures": []
        },
        "children": [
          {
            "node": {
              "id": "node:466675816eccada9058b682ddca3900fdafbde5bdbb8344d022c038e26b707df",
              "identity": "primary",
              "kind": "Resource",
              "recordKind": "sql_database.Table",
              "variant": "table",
              "primaryId": "urn:narys:sir:record:761761f4f870970d739641a7f0935f23395bc435a73509da30b76824de4d45b9",
              "label": "users",
              "labelBasis": "descriptive-name",
              "mode": "leaf",
              "represented": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:761761f4f870970d739641a7f0935f23395bc435a73509da30b76824de4d45b9"
                ]
              },
              "endpointMembers": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:761761f4f870970d739641a7f0935f23395bc435a73509da30b76824de4d45b9"
                ]
              },
              "contributingRecordIds": [],
              "membershipSupportIds": [
                "urn:narys:sir:association:8f1470199a6405a2edeab28518982876c378d6b248c81cd85b2607a1d7f88cd1"
              ],
              "facets": [],
              "supportBases": [
                "fixture"
              ],
              "roles": [],
              "navigation": [],
              "disclosures": [],
              "parentNodeId": "node:981854e2e278e3459d0cd7e3a33685479d790aedd7ae4f47294a8d1199f3c3fd"
            }
          },
          {
            "node": {
              "id": "node:6f46ebcef3efcc916dce344767a221bb05c629fddc0fa3c734f8eda85620b2ad",
              "identity": "primary",
              "kind": "Resource",
              "recordKind": "sql_database.Table",
              "variant": "table",
              "primaryId": "urn:narys:sir:record:b794d2d760ad809474e8fb87da0052d3ce7558b64b8163277d79fc3320adb026",
              "label": "sessions",
              "labelBasis": "descriptive-name",
              "mode": "leaf",
              "represented": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:b794d2d760ad809474e8fb87da0052d3ce7558b64b8163277d79fc3320adb026"
                ]
              },
              "endpointMembers": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:b794d2d760ad809474e8fb87da0052d3ce7558b64b8163277d79fc3320adb026"
                ]
              },
              "contributingRecordIds": [],
              "membershipSupportIds": [
                "urn:narys:sir:association:11d8f7cf10564cbd29431fdbe70c2bade30a47d410564e290c7391224144d175"
              ],
              "facets": [],
              "supportBases": [
                "fixture"
              ],
              "roles": [],
              "navigation": [],
              "disclosures": [],
              "parentNodeId": "node:981854e2e278e3459d0cd7e3a33685479d790aedd7ae4f47294a8d1199f3c3fd"
            }
          },
          {
            "node": {
              "id": "node:d0ad30e74ea55fdd4d46388ee87bcbfd6e4f0fa908e18bb694634e15f7393958",
              "identity": "primary",
              "kind": "Resource",
              "recordKind": "sql_database.Table",
              "variant": "table",
              "primaryId": "urn:narys:sir:record:2ab072005fdca8a723a598a64363cc5215eb1da06d98c96de873efdee7d5fd4b",
              "label": "projects",
              "labelBasis": "descriptive-name",
              "mode": "leaf",
              "represented": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:2ab072005fdca8a723a598a64363cc5215eb1da06d98c96de873efdee7d5fd4b"
                ]
              },
              "endpointMembers": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:2ab072005fdca8a723a598a64363cc5215eb1da06d98c96de873efdee7d5fd4b"
                ]
              },
              "contributingRecordIds": [],
              "membershipSupportIds": [
                "urn:narys:sir:association:dec877bba326de4fd1e1c9379c1655c4a2055aa0303605b76e3371b690b4da1d"
              ],
              "facets": [],
              "supportBases": [
                "fixture"
              ],
              "roles": [],
              "navigation": [],
              "disclosures": [],
              "parentNodeId": "node:981854e2e278e3459d0cd7e3a33685479d790aedd7ae4f47294a8d1199f3c3fd"
            }
          },
          {
            "node": {
              "id": "node:ad9ef3a110b044ccbbb096daf8f59b5a8c7c7f8a7205fa05fcbeeecafee4ec92",
              "identity": "primary",
              "kind": "Resource",
              "recordKind": "sql_database.Table",
              "variant": "table",
              "primaryId": "urn:narys:sir:record:75845439b15f89aaba1a4e72b4aefd708bb3292085b845264a845c313edcddb8",
              "label": "project_members",
              "labelBasis": "descriptive-name",
              "mode": "leaf",
              "represented": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:75845439b15f89aaba1a4e72b4aefd708bb3292085b845264a845c313edcddb8"
                ]
              },
              "endpointMembers": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:75845439b15f89aaba1a4e72b4aefd708bb3292085b845264a845c313edcddb8"
                ]
              },
              "contributingRecordIds": [],
              "membershipSupportIds": [
                "urn:narys:sir:association:730946cf4406270bed8a74efa2c58f806d755d2088a6dea3169d54933812640f"
              ],
              "facets": [],
              "supportBases": [
                "fixture"
              ],
              "roles": [],
              "navigation": [],
              "disclosures": [],
              "parentNodeId": "node:981854e2e278e3459d0cd7e3a33685479d790aedd7ae4f47294a8d1199f3c3fd"
            }
          },
          {
            "node": {
              "id": "node:cbbde36b6cf0b781842f77c88f254bc51f71ff2fda38126856dfe153c2f84b93",
              "identity": "primary",
              "kind": "Resource",
              "recordKind": "sql_database.Table",
              "variant": "table",
              "primaryId": "urn:narys:sir:record:19fb0c522aea72b89b9101e454d718fba5228cc7531ae6f8d6a3c93351061ef8",
              "label": "tasks",
              "labelBasis": "descriptive-name",
              "mode": "leaf",
              "represented": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:19fb0c522aea72b89b9101e454d718fba5228cc7531ae6f8d6a3c93351061ef8"
                ]
              },
              "endpointMembers": {
                "kind": "inline",
                "ids": [
                  "urn:narys:sir:record:19fb0c522aea72b89b9101e454d718fba5228cc7531ae6f8d6a3c93351061ef8"
                ]
              },
              "contributingRecordIds": [],
              "membershipSupportIds": [
                "urn:narys:sir:association:3ed139ac2853b13a6ee9287865e4bfe7e1cabdb760104a54214c55d514fb847c"
              ],
              "facets": [],
              "supportBases": [
                "fixture"
              ],
              "roles": [],
              "navigation": [],
              "disclosures": [],
              "parentNodeId": "node:981854e2e278e3459d0cd7e3a33685479d790aedd7ae4f47294a8d1199f3c3fd"
            }
          }
        ]
      }
    ]
  ],
  "links": [
    {
      "source": "node:d3e6cd01b2e6388616852f03df29bb7d41c952f2d0c6bd08cdb1e4b3c3be918e",
      "target": "node:0018214dfc28bebd4eebc3d0f8a8ce8580f8a9fb3d0ec757d905dc6d7d8a09a7",
      "label": "POST",
      "pattern": "dashed",
      "summary": "3 requests",
      "witnesses": [
        "edge:adc991a3379cf1031dbd992172f6ef2b2b257cafd6b50dc91cf2221c8a2a222d",
        "urn:narys:sir:record:6118057c6cd27dde506159ffb334830ee00a125ce703a6eb21750a466cb90646",
        "urn:narys:sir:record:71a80d8e738042fd3b6273fbc45b41d5b81ba2fc50be2e36e5e88c1ad5f49b77",
        "urn:narys:sir:record:fccfe90110a50f99cb2a75f32e6c66584f66991028efb473c12edc89bc747605",
        "urn:narys:sir:association:ba1c5ec2a9e29fa11dd426aa728ef8ab0026f89f64330628626f50e6d024b3b4",
        "urn:narys:sir:association:0f6d3c1a1b8f7e44418cdc2b0f4523d6874e8cf772365b3481c5d233ee455361",
        "urn:narys:sir:association:27894f94101a4807a95bf08acfea3b32185dc81577f8c0573f76adea91629412",
        "urn:narys:sir:record:41612c35f8ac0e25bb4e7c3ed94b6cb08be81fc1fd9a5acc7625db75b5e9061f",
        "urn:narys:sir:record:782bd53123c4d4ac932a2230f820e89578164c64c825a39c507e27ca50125223",
        "urn:narys:sir:record:b1f21014f4107cda8ecc7f916c334f738be9a3eba6527b9fa14124f187250fb5",
        "urn:narys:sir:record:7472f0db683d8893d47de64f941545e67d8a83927dae9692a883949ede1caea0",
        "urn:narys:sir:record:4bbb5a378a4c42c51d3dd543b7548b3461f3c901a7f28c9cb3d04a1231002eee",
        "urn:narys:sir:record:9859418b3cfecda7b51ee844f8951a29a250f7cb14122931532fe8e4458084e4",
        "urn:narys:sir:record:714c870a93aaf7bae80cec64be869e4944bd98de3fc85b2dabe49e72e447acf6",
        "urn:narys:sir:record:cba0afa584dfa2d4819047e849d0c65c542bc8243a8b1ab419702780f4c82d6c",
        "urn:narys:sir:record:1a6da91ee35b4687e7ba25075bb763cecd247fefb1510e07f97d81c072f39e39",
        "urn:narys:sir:record:998aef77bb205e354841fac6e699048edd5d28e1a86f16ffd08576cf229d831b",
        "urn:narys:sir:record:459dbd32b283595dc488e8c0a95b801e43faa04985331c59074aa152fa692432",
        "urn:narys:sir:association:a5df0f3d8c6aeb7376083d69defee708181c70aabced5ee21a770a8eb545b76c",
        "urn:narys:sir:association:4f618aa4b747e9e35aba3d662c67b273070e4b22fbec666f997ff04659dfc262",
        "urn:narys:sir:association:df0f3c882ca396411c19854c792a50243b3724ec26e9afa4dfe739f96948745d",
        "urn:narys:sir:record:d249f461018bee4da091cce62f986cf28d497ea3f5b90a21343e9865f63d2b5a",
        "urn:narys:sir:record:ca42b5b5f1145a3a41db14b50d9b482678988f152f2644a5a148ba94406928df",
        "urn:narys:sir:record:f793dc4da2b4b4d8cf548b137dc36ecb091c083c143da849e1d25692c0ca0ab7",
        "urn:narys:sir:association:0dc66ba3b12e12ec4b78b9c58daf014ef674b9e1d0c22b0256705930f797949a",
        "urn:narys:sir:association:edc992865fc2c1d8ae4b02af6b447b838ae36c802a0f45fcbcb134a9493f92b4",
        "edge:5467436f3234e2055dcea1c06178914f8f3014088a9a429a179f13d6cab07278",
        "edge:1eb9a58b42ec7a1199a99851176b24ad4d2f2050436eb1bb264a845b57b0d59c"
      ]
    },
    {
      "source": "node:811270adc862706f221eed6b587002d9e9fb2cbabfb28661cceed453e97f742c",
      "target": "node:981854e2e278e3459d0cd7e3a33685479d790aedd7ae4f47294a8d1199f3c3fd",
      "label": "May create",
      "pattern": "dotted",
      "summary": "May read / save",
      "overview": "Task storage",
      "witnesses": [
        "edge:929bb949539927323d81d9bbd160becc41fa6cd6987a80a032e115d0d8616175",
        "urn:narys:sir:record:418a6bc03be98ba718fe2e04d5df647cc36a511ed895e13e683879d74f6686b0",
        "urn:narys:sir:record:bd91b4579ba2099254d3f64676127eb0ca40fb8db76c4953848558b4938238ef",
        "urn:narys:sir:record:fec91b9bfb6741d50c3d4aae32a4e7dee964f5de9295fea091120a7092707f73",
        "urn:narys:sir:association:ba2a2bd793e612927f80d23c4e05623b64971a045ea5ef673611b9588f796e52",
        "edge:215bdc25389f48f28e03805a06b1fc5c2f96dd184e61477ee09bb89c6d7fdc6c"
      ]
    }
  ]
} as const satisfies ArchitectureMapData;

// prettier-ignore
export const historicalInspections = {
  "node:0b48f13cf01b02935da8ad4eebad83257acdc6587a575d4ab9be09c5c85cb45e": {
    "target": {
      "node": {
        "id": "node:53a0fb53f6e37c29eced2b539ebc7ad935cf96039430592ee0d6401881693acb",
        "identity": "primary",
        "kind": "Callable",
        "recordKind": "Callable",
        "variant": "callable",
        "primaryId": "urn:narys:sir:record:7472f0db683d8893d47de64f941545e67d8a83927dae9692a883949ede1caea0",
        "label": "createTask",
        "labelBasis": "descriptive-name",
        "mode": "leaf",
        "represented": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:7472f0db683d8893d47de64f941545e67d8a83927dae9692a883949ede1caea0"
          ]
        },
        "endpointMembers": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:7472f0db683d8893d47de64f941545e67d8a83927dae9692a883949ede1caea0"
          ]
        },
        "contributingRecordIds": [],
        "membershipSupportIds": [
          "urn:narys:sir:association:bb849cfa3d10d68bd2ffc1a3bdca63f84d5a91992853afa6704ae73ad96dfdf3"
        ],
        "facets": [],
        "supportBases": [
          "deterministic"
        ],
        "roles": [],
        "navigation": [
          {
            "kind": "open-focus",
            "anchorId": "urn:narys:sir:record:7472f0db683d8893d47de64f941545e67d8a83927dae9692a883949ede1caea0",
            "lens": "body",
            "perspective": "behaviour",
            "detail": "detailed"
          }
        ],
        "disclosures": []
      },
      "request": {
        "schemaVersion": "0.1.0-draft.3",
        "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
        "sceneId": "scene:366bbf8215ba6483c2e97959f8fd32de5e269bb795b4c53e0bbe28f27d74e95f",
        "selection": {
          "kind": "node",
          "id": "node:53a0fb53f6e37c29eced2b539ebc7ad935cf96039430592ee0d6401881693acb"
        },
        "section": "source",
        "citation": {
          "kind": "record",
          "recordId": "urn:narys:sir:record:7472f0db683d8893d47de64f941545e67d8a83927dae9692a883949ede1caea0"
        },
        "evidenceId": "urn:narys:sir:record:47f6bed63acac6e08b95c340a36b75d8e7692c3ede9aad433f8d75fadad4d450"
      },
      "resultId": "result:3984fc007acca7eb26f6a597635f23ff9accc0a08e8a0e45deb6113a3b3b155d",
      "scopeId": "scope:89901178823c4e785e0f3ebe12c1bbd95479baf1f695670f73f26af19b2e09a7",
      "context": {
        "kind": "contextless"
      },
      "sourceStatus": "fixture"
    },
    "path": "src/TaskBoard.tsx",
    "startLine": 17,
    "highlights": [
      {
        "start": 0,
        "end": 5,
        "kind": "keyword"
      },
      {
        "start": 6,
        "end": 14,
        "kind": "keyword"
      },
      {
        "start": 37,
        "end": 43,
        "kind": "keyword"
      },
      {
        "start": 52,
        "end": 58,
        "kind": "keyword"
      },
      {
        "start": 64,
        "end": 69,
        "kind": "keyword"
      },
      {
        "start": 81,
        "end": 86,
        "kind": "keyword"
      },
      {
        "start": 87,
        "end": 92,
        "kind": "function"
      },
      {
        "start": 110,
        "end": 128,
        "kind": "function"
      },
      {
        "start": 239,
        "end": 248,
        "kind": "function"
      },
      {
        "start": 269,
        "end": 271,
        "kind": "keyword"
      },
      {
        "start": 287,
        "end": 292,
        "kind": "keyword"
      },
      {
        "start": 293,
        "end": 296,
        "kind": "keyword"
      }
    ]
  },
  "node:d3e6cd01b2e6388616852f03df29bb7d41c952f2d0c6bd08cdb1e4b3c3be918e": {
    "target": {
      "node": {
        "id": "node:d3e6cd01b2e6388616852f03df29bb7d41c952f2d0c6bd08cdb1e4b3c3be918e",
        "identity": "primary",
        "kind": "Action",
        "recordKind": "Assignment",
        "variant": "assignment",
        "primaryId": "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d",
        "label": "Assignment",
        "labelBasis": "registered-kind",
        "mode": "collapsed",
        "represented": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:07a846370cfee29e9b261dc1f746c49a08cc8b825efc97122e435989350152db",
            "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d",
            "urn:narys:sir:record:5c5386c9fbd568b3cddd7c8ef0c3bb9ccdf5f55b65e6d9cf674fa8bea23db41a",
            "urn:narys:sir:record:782bd53123c4d4ac932a2230f820e89578164c64c825a39c507e27ca50125223",
            "urn:narys:sir:record:8db7e9b31a22c15d420e49d2dfce7b66d37ba3aa20edf83d79d6723a905bd272",
            "urn:narys:sir:record:bad0d14f1c6da1f1dbb3cc253e96fd1e05caeff59bdfb41a7d80210209b57233",
            "urn:narys:sir:record:df3cfecf70aa5762100160e73f48dcfedef43ad4c2f7964b776667079b68ea46"
          ]
        },
        "endpointMembers": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:07a846370cfee29e9b261dc1f746c49a08cc8b825efc97122e435989350152db",
            "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d",
            "urn:narys:sir:record:5c5386c9fbd568b3cddd7c8ef0c3bb9ccdf5f55b65e6d9cf674fa8bea23db41a",
            "urn:narys:sir:record:782bd53123c4d4ac932a2230f820e89578164c64c825a39c507e27ca50125223",
            "urn:narys:sir:record:8db7e9b31a22c15d420e49d2dfce7b66d37ba3aa20edf83d79d6723a905bd272",
            "urn:narys:sir:record:bad0d14f1c6da1f1dbb3cc253e96fd1e05caeff59bdfb41a7d80210209b57233",
            "urn:narys:sir:record:df3cfecf70aa5762100160e73f48dcfedef43ad4c2f7964b776667079b68ea46"
          ]
        },
        "contributingRecordIds": [],
        "membershipSupportIds": [],
        "facets": [],
        "supportBases": [
          "deterministic"
        ],
        "roles": [],
        "navigation": [
          {
            "kind": "open-focus",
            "anchorId": "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d",
            "lens": "behaviour",
            "perspective": "behaviour",
            "detail": "detailed"
          },
          {
            "kind": "expand-inline",
            "anchorId": "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d",
            "lens": "behaviour"
          }
        ],
        "disclosures": [
          {
            "reason": "opaque-interior",
            "subjectId": "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d"
          }
        ]
      },
      "request": {
        "schemaVersion": "0.1.0-draft.3",
        "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
        "sceneId": "scene:cfd080abd0d1d0654468b4dbfb2bbfaedee4ebf6908ea2cdda31cee6f72bb751",
        "selection": {
          "kind": "node",
          "id": "node:d3e6cd01b2e6388616852f03df29bb7d41c952f2d0c6bd08cdb1e4b3c3be918e"
        },
        "section": "source",
        "citation": {
          "kind": "record",
          "recordId": "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d"
        },
        "evidenceId": "urn:narys:sir:record:e4f3ac1db35bb116c2ba54d8cd778d808bd2a1bb8624d2b5d3ffacafefa1249d"
      },
      "resultId": "result:2e0bc8b2620f4b40e1ca1c41a7bf32762b725d32d7f9d1dcd24fbfe5682f9fbb",
      "scopeId": "scope:e1ccb18b6bb90cf618fb30eac957f0298a135390bd0f0624653af2f9d966c351",
      "context": {
        "kind": "contextless"
      },
      "sourceStatus": "fixture"
    },
    "path": "src/TaskBoard.tsx",
    "startLine": 18,
    "highlights": [
      {
        "start": 11,
        "end": 16,
        "kind": "keyword"
      },
      {
        "start": 17,
        "end": 22,
        "kind": "function"
      },
      {
        "start": 40,
        "end": 58,
        "kind": "function"
      },
      {
        "start": 169,
        "end": 178,
        "kind": "function"
      }
    ]
  },
  "node:4c4fc45a122b9d8d2e8ca3718bc43171c2aa06e1c02fed2ff0d3eae835693a57": {
    "target": {
      "node": {
        "id": "node:4c4fc45a122b9d8d2e8ca3718bc43171c2aa06e1c02fed2ff0d3eae835693a57",
        "identity": "primary",
        "kind": "Decision",
        "recordKind": "Decision",
        "variant": "decision",
        "primaryId": "urn:narys:sir:record:c107cd1b4af7d49d7f97d2d35ddf9a465b5bceb1e7bfe08d9f1ce09280bc1992",
        "label": "Decision",
        "labelBasis": "registered-kind",
        "mode": "collapsed",
        "represented": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:2a743d769136fb2b38ad45a0a87d4d26e653c81f18aa58d5ca9de346c4ed1e75",
            "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
            "urn:narys:sir:record:4dd2b5301c31d0ade7dd3ebca1bf2e03086a72a70bd99f6996d83ab261c84230",
            "urn:narys:sir:record:6a3587d14a0e4a8fc261e2ba8af4b077ec80c5600b05ffad058bddb3585c9498",
            "urn:narys:sir:record:c107cd1b4af7d49d7f97d2d35ddf9a465b5bceb1e7bfe08d9f1ce09280bc1992",
            "urn:narys:sir:record:c894221bb033f50a544219ea0861a832b5d5f58f1f09eda39d3ca4d05c77b93b",
            "urn:narys:sir:record:f1bce2dd1d152a0470d5f2b7808496841817c392a97c5f464ed51926bbf631c8"
          ]
        },
        "endpointMembers": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:2a743d769136fb2b38ad45a0a87d4d26e653c81f18aa58d5ca9de346c4ed1e75",
            "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
            "urn:narys:sir:record:4dd2b5301c31d0ade7dd3ebca1bf2e03086a72a70bd99f6996d83ab261c84230",
            "urn:narys:sir:record:6a3587d14a0e4a8fc261e2ba8af4b077ec80c5600b05ffad058bddb3585c9498",
            "urn:narys:sir:record:c107cd1b4af7d49d7f97d2d35ddf9a465b5bceb1e7bfe08d9f1ce09280bc1992",
            "urn:narys:sir:record:c894221bb033f50a544219ea0861a832b5d5f58f1f09eda39d3ca4d05c77b93b",
            "urn:narys:sir:record:f1bce2dd1d152a0470d5f2b7808496841817c392a97c5f464ed51926bbf631c8"
          ]
        },
        "contributingRecordIds": [],
        "membershipSupportIds": [],
        "facets": [],
        "supportBases": [
          "deterministic"
        ],
        "roles": [],
        "navigation": [
          {
            "kind": "open-focus",
            "anchorId": "urn:narys:sir:record:c107cd1b4af7d49d7f97d2d35ddf9a465b5bceb1e7bfe08d9f1ce09280bc1992",
            "lens": "behaviour",
            "perspective": "behaviour",
            "detail": "detailed"
          },
          {
            "kind": "expand-inline",
            "anchorId": "urn:narys:sir:record:c107cd1b4af7d49d7f97d2d35ddf9a465b5bceb1e7bfe08d9f1ce09280bc1992",
            "lens": "behaviour"
          }
        ],
        "disclosures": [
          {
            "reason": "opaque-interior",
            "subjectId": "urn:narys:sir:record:c107cd1b4af7d49d7f97d2d35ddf9a465b5bceb1e7bfe08d9f1ce09280bc1992"
          }
        ]
      },
      "request": {
        "schemaVersion": "0.1.0-draft.3",
        "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
        "sceneId": "scene:cfd080abd0d1d0654468b4dbfb2bbfaedee4ebf6908ea2cdda31cee6f72bb751",
        "selection": {
          "kind": "node",
          "id": "node:4c4fc45a122b9d8d2e8ca3718bc43171c2aa06e1c02fed2ff0d3eae835693a57"
        },
        "section": "source",
        "citation": {
          "kind": "record",
          "recordId": "urn:narys:sir:record:c107cd1b4af7d49d7f97d2d35ddf9a465b5bceb1e7bfe08d9f1ce09280bc1992"
        },
        "evidenceId": "urn:narys:sir:record:b4adbfca1b85a0ba67150dd9ec9666e34cce5f744f08f81c0c409fd5a58c3085"
      },
      "resultId": "result:2e0bc8b2620f4b40e1ca1c41a7bf32762b725d32d7f9d1dcd24fbfe5682f9fbb",
      "scopeId": "scope:e1ccb18b6bb90cf618fb30eac957f0298a135390bd0f0624653af2f9d966c351",
      "context": {
        "kind": "contextless"
      },
      "sourceStatus": "fixture"
    },
    "path": "src/TaskBoard.tsx",
    "startLine": 23,
    "highlights": [
      {
        "start": 0,
        "end": 2,
        "kind": "keyword"
      },
      {
        "start": 18,
        "end": 23,
        "kind": "keyword"
      },
      {
        "start": 24,
        "end": 27,
        "kind": "keyword"
      }
    ]
  },
  "node:4e5c25ebc62073b8f49f2b779f065c8fb17411b6c85c3d03f1c24679d82e79f2": {
    "target": {
      "node": {
        "id": "node:4e5c25ebc62073b8f49f2b779f065c8fb17411b6c85c3d03f1c24679d82e79f2",
        "identity": "primary",
        "kind": "ControlTransfer",
        "recordKind": "Throw",
        "variant": "throw",
        "primaryId": "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
        "label": "Throw",
        "labelBasis": "registered-kind",
        "mode": "collapsed",
        "represented": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
            "urn:narys:sir:record:c894221bb033f50a544219ea0861a832b5d5f58f1f09eda39d3ca4d05c77b93b"
          ]
        },
        "endpointMembers": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
            "urn:narys:sir:record:c894221bb033f50a544219ea0861a832b5d5f58f1f09eda39d3ca4d05c77b93b"
          ]
        },
        "contributingRecordIds": [],
        "membershipSupportIds": [],
        "facets": [],
        "supportBases": [
          "deterministic"
        ],
        "roles": [],
        "navigation": [
          {
            "kind": "open-focus",
            "anchorId": "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
            "lens": "behaviour",
            "perspective": "behaviour",
            "detail": "detailed"
          },
          {
            "kind": "expand-inline",
            "anchorId": "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f",
            "lens": "behaviour"
          }
        ],
        "disclosures": [
          {
            "reason": "opaque-interior",
            "subjectId": "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f"
          }
        ],
        "parentNodeId": "node:7f3997476394122b9011f7d970edc574bc13cc9ad1ca1ebcd36288c54a165c40"
      },
      "request": {
        "schemaVersion": "0.1.0-draft.3",
        "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
        "sceneId": "scene:a98ec2c3c888a77fd6cfeafb1e8ee5e1047a9ab5b893259276bb85c9950b92f9",
        "selection": {
          "kind": "node",
          "id": "node:4e5c25ebc62073b8f49f2b779f065c8fb17411b6c85c3d03f1c24679d82e79f2"
        },
        "section": "source",
        "citation": {
          "kind": "record",
          "recordId": "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f"
        },
        "evidenceId": "urn:narys:sir:record:fef8e6d267f0923f29efff5c3d13416fba1dd37370441830a3bd426bb373c6e0"
      },
      "resultId": "result:0023bd20443581269a04a45bd79934bcb86c2dcd1247a1c2a3c0fb8d57de834f",
      "scopeId": "scope:e1ccb18b6bb90cf618fb30eac957f0298a135390bd0f0624653af2f9d966c351",
      "context": {
        "kind": "contextless"
      },
      "sourceStatus": "fixture"
    },
    "path": "src/TaskBoard.tsx",
    "startLine": 23,
    "highlights": [
      {
        "start": 0,
        "end": 5,
        "kind": "keyword"
      },
      {
        "start": 6,
        "end": 9,
        "kind": "keyword"
      }
    ]
  },
  "node:0018214dfc28bebd4eebc3d0f8a8ce8580f8a9fb3d0ec757d905dc6d7d8a09a7": {
    "target": {
      "node": {
        "id": "node:ce1198359f19238917884f5bfa419c1d4e012d8985ed285d0b960ca69caac185",
        "identity": "primary",
        "kind": "Callable",
        "recordKind": "Callable",
        "variant": "callable",
        "primaryId": "urn:narys:sir:record:459dbd32b283595dc488e8c0a95b801e43faa04985331c59074aa152fa692432",
        "label": "POST",
        "labelBasis": "descriptive-name",
        "mode": "leaf",
        "represented": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:459dbd32b283595dc488e8c0a95b801e43faa04985331c59074aa152fa692432"
          ]
        },
        "endpointMembers": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:459dbd32b283595dc488e8c0a95b801e43faa04985331c59074aa152fa692432"
          ]
        },
        "contributingRecordIds": [],
        "membershipSupportIds": [
          "urn:narys:sir:association:bde3eb60efd9caeb96e44f711484b24e70be6cf074db00a30ebe81bdee21f9d0"
        ],
        "facets": [],
        "supportBases": [
          "deterministic"
        ],
        "roles": [],
        "navigation": [
          {
            "kind": "open-focus",
            "anchorId": "urn:narys:sir:record:459dbd32b283595dc488e8c0a95b801e43faa04985331c59074aa152fa692432",
            "lens": "structure",
            "perspective": "architecture",
            "detail": "overview"
          },
          {
            "kind": "open-focus",
            "anchorId": "urn:narys:sir:record:459dbd32b283595dc488e8c0a95b801e43faa04985331c59074aa152fa692432",
            "lens": "body",
            "perspective": "behaviour",
            "detail": "detailed"
          }
        ],
        "disclosures": [
          {
            "reason": "analysis-gap",
            "subjectId": "urn:narys:sir:record:459dbd32b283595dc488e8c0a95b801e43faa04985331c59074aa152fa692432",
            "related": {
              "kind": "inline",
              "ids": [
                "urn:narys:sir:record:6d3938730ff43a183bd7b6bba0192d094e7ce408df00439d45bb562f43a825f2"
              ]
            }
          }
        ]
      },
      "request": {
        "schemaVersion": "0.1.0-draft.3",
        "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
        "sceneId": "scene:06436195b06403a1b6db08e19d0f9f52f381f1bb218cb31875fa42d3d6e23e76",
        "selection": {
          "kind": "node",
          "id": "node:ce1198359f19238917884f5bfa419c1d4e012d8985ed285d0b960ca69caac185"
        },
        "section": "source",
        "citation": {
          "kind": "record",
          "recordId": "urn:narys:sir:record:459dbd32b283595dc488e8c0a95b801e43faa04985331c59074aa152fa692432"
        },
        "evidenceId": "urn:narys:sir:record:92c9c1e65ade0e4564c28ef6719abfecc3e154f1a6e68dd1f73288f3e3064099"
      },
      "resultId": "result:908c560cad4c7c1946982163a41b4af1dd7d4a12bfc8738a1cb962adc6eef483",
      "scopeId": "scope:c6dc916f803f9aa2a187a6f370f48448009081621a1b083beb0b10a7f75a6f8b",
      "context": {
        "kind": "contextless"
      },
      "sourceStatus": "fixture"
    },
    "path": "src/app/api/projects/[projectId]/tasks/route.ts",
    "startLine": 44,
    "highlights": [
      {
        "start": 0,
        "end": 6,
        "kind": "keyword"
      },
      {
        "start": 7,
        "end": 12,
        "kind": "keyword"
      },
      {
        "start": 13,
        "end": 21,
        "kind": "keyword"
      },
      {
        "start": 75,
        "end": 80,
        "kind": "keyword"
      },
      {
        "start": 97,
        "end": 102,
        "kind": "keyword"
      },
      {
        "start": 113,
        "end": 118,
        "kind": "keyword"
      },
      {
        "start": 133,
        "end": 147,
        "kind": "function"
      },
      {
        "start": 160,
        "end": 162,
        "kind": "keyword"
      },
      {
        "start": 171,
        "end": 177,
        "kind": "keyword"
      },
      {
        "start": 178,
        "end": 181,
        "kind": "keyword"
      },
      {
        "start": 191,
        "end": 195,
        "kind": "keyword"
      },
      {
        "start": 217,
        "end": 219,
        "kind": "keyword"
      },
      {
        "start": 229,
        "end": 236,
        "kind": "function"
      },
      {
        "start": 255,
        "end": 261,
        "kind": "keyword"
      },
      {
        "start": 262,
        "end": 265,
        "kind": "keyword"
      },
      {
        "start": 275,
        "end": 279,
        "kind": "keyword"
      },
      {
        "start": 301,
        "end": 306,
        "kind": "keyword"
      },
      {
        "start": 314,
        "end": 321,
        "kind": "keyword"
      },
      {
        "start": 324,
        "end": 329,
        "kind": "keyword"
      },
      {
        "start": 338,
        "end": 342,
        "kind": "function"
      },
      {
        "start": 345,
        "end": 350,
        "kind": "function"
      },
      {
        "start": 371,
        "end": 373,
        "kind": "keyword"
      },
      {
        "start": 380,
        "end": 386,
        "kind": "keyword"
      },
      {
        "start": 423,
        "end": 427,
        "kind": "keyword"
      },
      {
        "start": 445,
        "end": 447,
        "kind": "keyword"
      },
      {
        "start": 462,
        "end": 468,
        "kind": "keyword"
      },
      {
        "start": 514,
        "end": 518,
        "kind": "function"
      },
      {
        "start": 529,
        "end": 535,
        "kind": "keyword"
      },
      {
        "start": 536,
        "end": 539,
        "kind": "keyword"
      },
      {
        "start": 549,
        "end": 553,
        "kind": "keyword"
      },
      {
        "start": 575,
        "end": 581,
        "kind": "keyword"
      },
      {
        "start": 591,
        "end": 595,
        "kind": "function"
      },
      {
        "start": 596,
        "end": 601,
        "kind": "keyword"
      },
      {
        "start": 608,
        "end": 614,
        "kind": "function"
      },
      {
        "start": 638,
        "end": 642,
        "kind": "function"
      }
    ]
  },
  "node:ff9884e7ceb435b3da08804bd0d25934e3b273e3380b69becafdbef19c463db3": {
    "target": {
      "node": {
        "id": "node:ff9884e7ceb435b3da08804bd0d25934e3b273e3380b69becafdbef19c463db3",
        "identity": "primary",
        "kind": "Action",
        "recordKind": "Assignment",
        "variant": "assignment",
        "primaryId": "urn:narys:sir:record:05d4027d10097a9d1a9645b5016c3835475380310e5d0d36430fc857eb05ead6",
        "label": "Assignment",
        "labelBasis": "registered-kind",
        "mode": "collapsed",
        "represented": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:05d4027d10097a9d1a9645b5016c3835475380310e5d0d36430fc857eb05ead6",
            "urn:narys:sir:record:2aefd7a4defd117d824c3c9c571bcc6fbe5432bcc05499b45b07eef60f5dbdc4",
            "urn:narys:sir:record:5f255e22c6af0f92c96acd4c92237816c20f3b8368f97cfcc8b09bbc278e0f1f",
            "urn:narys:sir:record:7e3be3715020d1172f253f1fe10cac4d7bef9ef24a825408f64a86cba7d7d2d3",
            "urn:narys:sir:record:98e3a7c2e436cf97ead7e0e463cae3639c775158b4ea11ef21213e6180b93d55",
            "urn:narys:sir:record:aa7f5c6053321196816d2dce4c579755b88c746a0c0dcdd99ff462f444131223"
          ]
        },
        "endpointMembers": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:05d4027d10097a9d1a9645b5016c3835475380310e5d0d36430fc857eb05ead6",
            "urn:narys:sir:record:2aefd7a4defd117d824c3c9c571bcc6fbe5432bcc05499b45b07eef60f5dbdc4",
            "urn:narys:sir:record:5f255e22c6af0f92c96acd4c92237816c20f3b8368f97cfcc8b09bbc278e0f1f",
            "urn:narys:sir:record:7e3be3715020d1172f253f1fe10cac4d7bef9ef24a825408f64a86cba7d7d2d3",
            "urn:narys:sir:record:98e3a7c2e436cf97ead7e0e463cae3639c775158b4ea11ef21213e6180b93d55",
            "urn:narys:sir:record:aa7f5c6053321196816d2dce4c579755b88c746a0c0dcdd99ff462f444131223"
          ]
        },
        "contributingRecordIds": [],
        "membershipSupportIds": [],
        "facets": [],
        "supportBases": [
          "deterministic"
        ],
        "roles": [],
        "navigation": [
          {
            "kind": "open-focus",
            "anchorId": "urn:narys:sir:record:05d4027d10097a9d1a9645b5016c3835475380310e5d0d36430fc857eb05ead6",
            "lens": "behaviour",
            "perspective": "behaviour",
            "detail": "detailed"
          },
          {
            "kind": "expand-inline",
            "anchorId": "urn:narys:sir:record:05d4027d10097a9d1a9645b5016c3835475380310e5d0d36430fc857eb05ead6",
            "lens": "behaviour"
          }
        ],
        "disclosures": [
          {
            "reason": "opaque-interior",
            "subjectId": "urn:narys:sir:record:05d4027d10097a9d1a9645b5016c3835475380310e5d0d36430fc857eb05ead6"
          }
        ]
      },
      "request": {
        "schemaVersion": "0.1.0-draft.3",
        "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
        "sceneId": "scene:3021f7f4da52ae6fa0c126e06b81bc635a65f2391fc806bb30cbe8d4250b18f5",
        "selection": {
          "kind": "node",
          "id": "node:ff9884e7ceb435b3da08804bd0d25934e3b273e3380b69becafdbef19c463db3"
        },
        "section": "source",
        "citation": {
          "kind": "record",
          "recordId": "urn:narys:sir:record:05d4027d10097a9d1a9645b5016c3835475380310e5d0d36430fc857eb05ead6"
        },
        "evidenceId": "urn:narys:sir:record:07c1960a65e32b59787c7a8b04c95693c03a47486f40dc18f21e9335236cb665"
      },
      "resultId": "result:2be352e88ee87148e25cd38d8c121c4277f3e60c3e2cc12c7f825a5dc7096040",
      "scopeId": "scope:e7857b1e99b5187b8c37509d3ef0f7b2355aae7cda60f508eae3b91301ecd690",
      "context": {
        "kind": "contextless"
      },
      "sourceStatus": "fixture"
    },
    "path": "src/app/api/projects/[projectId]/tasks/route.ts",
    "startLine": 49,
    "highlights": [
      {
        "start": 7,
        "end": 14,
        "kind": "keyword"
      },
      {
        "start": 17,
        "end": 22,
        "kind": "keyword"
      },
      {
        "start": 31,
        "end": 35,
        "kind": "function"
      },
      {
        "start": 38,
        "end": 43,
        "kind": "function"
      }
    ]
  },
  "node:f4286614c5ea3692f1eb19d58a348e2368c903f7335ab36163f5ca768d7566f9": {
    "target": {
      "node": {
        "id": "node:f4286614c5ea3692f1eb19d58a348e2368c903f7335ab36163f5ca768d7566f9",
        "identity": "primary",
        "kind": "Decision",
        "recordKind": "Decision",
        "variant": "decision",
        "primaryId": "urn:narys:sir:record:f9d93b705fa9dd891704d1aae0ac635cf479d4031313d03fdd852a28eacccd64",
        "label": "Decision",
        "labelBasis": "registered-kind",
        "mode": "collapsed",
        "represented": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:2ecdab5cee3a83c7b2b9f2e66196ae3be3a4a8db1ca09e4caba6ad976b6ff651",
            "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286",
            "urn:narys:sir:record:94d7ddab0b261e8406b46d89fd85f079e34d69f63ca8c37cea3d4bd03562cc8b",
            "urn:narys:sir:record:b128884f8b2ac931ee653df6d564a3c2b2b7bc400a0da42c8863e504fed1f86c",
            "urn:narys:sir:record:b2da397546cb4c517a7486b955106f2b32ef72c28234d625ed79f90239a77ba1",
            "urn:narys:sir:record:f270342c773dc10ae209e8284d0dd4efde45bf91956d2c6271ccf1694acdf1f1",
            "urn:narys:sir:record:f4f1673be8cf139a810e84614ed031f1f48da793e25685974062a99892a4f86f",
            "urn:narys:sir:record:f9d93b705fa9dd891704d1aae0ac635cf479d4031313d03fdd852a28eacccd64"
          ]
        },
        "endpointMembers": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:2ecdab5cee3a83c7b2b9f2e66196ae3be3a4a8db1ca09e4caba6ad976b6ff651",
            "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286",
            "urn:narys:sir:record:94d7ddab0b261e8406b46d89fd85f079e34d69f63ca8c37cea3d4bd03562cc8b",
            "urn:narys:sir:record:b128884f8b2ac931ee653df6d564a3c2b2b7bc400a0da42c8863e504fed1f86c",
            "urn:narys:sir:record:b2da397546cb4c517a7486b955106f2b32ef72c28234d625ed79f90239a77ba1",
            "urn:narys:sir:record:f270342c773dc10ae209e8284d0dd4efde45bf91956d2c6271ccf1694acdf1f1",
            "urn:narys:sir:record:f4f1673be8cf139a810e84614ed031f1f48da793e25685974062a99892a4f86f",
            "urn:narys:sir:record:f9d93b705fa9dd891704d1aae0ac635cf479d4031313d03fdd852a28eacccd64"
          ]
        },
        "contributingRecordIds": [],
        "membershipSupportIds": [],
        "facets": [],
        "supportBases": [
          "deterministic"
        ],
        "roles": [],
        "navigation": [
          {
            "kind": "open-focus",
            "anchorId": "urn:narys:sir:record:f9d93b705fa9dd891704d1aae0ac635cf479d4031313d03fdd852a28eacccd64",
            "lens": "behaviour",
            "perspective": "behaviour",
            "detail": "detailed"
          },
          {
            "kind": "expand-inline",
            "anchorId": "urn:narys:sir:record:f9d93b705fa9dd891704d1aae0ac635cf479d4031313d03fdd852a28eacccd64",
            "lens": "behaviour"
          }
        ],
        "disclosures": [
          {
            "reason": "opaque-interior",
            "subjectId": "urn:narys:sir:record:f9d93b705fa9dd891704d1aae0ac635cf479d4031313d03fdd852a28eacccd64"
          }
        ]
      },
      "request": {
        "schemaVersion": "0.1.0-draft.3",
        "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
        "sceneId": "scene:3021f7f4da52ae6fa0c126e06b81bc635a65f2391fc806bb30cbe8d4250b18f5",
        "selection": {
          "kind": "node",
          "id": "node:f4286614c5ea3692f1eb19d58a348e2368c903f7335ab36163f5ca768d7566f9"
        },
        "section": "source",
        "citation": {
          "kind": "record",
          "recordId": "urn:narys:sir:record:f9d93b705fa9dd891704d1aae0ac635cf479d4031313d03fdd852a28eacccd64"
        },
        "evidenceId": "urn:narys:sir:record:6db24c82a430e5d2928689f2ebf4f26acf3bf712b87cb030c59f6acac9441e2b"
      },
      "resultId": "result:2be352e88ee87148e25cd38d8c121c4277f3e60c3e2cc12c7f825a5dc7096040",
      "scopeId": "scope:e7857b1e99b5187b8c37509d3ef0f7b2355aae7cda60f508eae3b91301ecd690",
      "context": {
        "kind": "contextless"
      },
      "sourceStatus": "fixture"
    },
    "path": "src/app/api/projects/[projectId]/tasks/route.ts",
    "startLine": 50,
    "highlights": [
      {
        "start": 0,
        "end": 2,
        "kind": "keyword"
      },
      {
        "start": 9,
        "end": 15,
        "kind": "keyword"
      },
      {
        "start": 52,
        "end": 56,
        "kind": "keyword"
      },
      {
        "start": 74,
        "end": 76,
        "kind": "keyword"
      },
      {
        "start": 91,
        "end": 97,
        "kind": "keyword"
      },
      {
        "start": 143,
        "end": 147,
        "kind": "function"
      },
      {
        "start": 158,
        "end": 164,
        "kind": "keyword"
      },
      {
        "start": 165,
        "end": 168,
        "kind": "keyword"
      },
      {
        "start": 178,
        "end": 182,
        "kind": "keyword"
      }
    ]
  },
  "node:fd5bb5b966497adf3dd8851d6320177e590aa108868e65acce16e1824e2dd60a": {
    "target": {
      "node": {
        "id": "node:fd5bb5b966497adf3dd8851d6320177e590aa108868e65acce16e1824e2dd60a",
        "identity": "primary",
        "kind": "ControlTransfer",
        "recordKind": "Return",
        "variant": "return",
        "primaryId": "urn:narys:sir:record:72969c2944c6a8cde0cb139abfac28bbf90401012b5adec6d16a700ba77537ca",
        "label": "Return",
        "labelBasis": "registered-kind",
        "mode": "collapsed",
        "represented": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:08ab75d545f8d6fe8f7a1a523d70c28452c895decefa5cf6818b04cdfd75a09a",
            "urn:narys:sir:record:11f3778c36a63e8d75bda6d39646c7d401ec60da2c74a0fce8f822d4e509ffd3",
            "urn:narys:sir:record:42ff7ba62d56092134579bbe3e5d582f43c1be44af743698d0bcdf1f68581f1b",
            "urn:narys:sir:record:45a4d393a292b55bc4b9b42d491792733a56b582cdb956db6b0a887b9b73d018",
            "urn:narys:sir:record:70c0e0005f10832bff102ae11d116b34e4d4f747168469b06eaac5d930a88797",
            "urn:narys:sir:record:72969c2944c6a8cde0cb139abfac28bbf90401012b5adec6d16a700ba77537ca",
            "urn:narys:sir:record:b8cb604188c2acb3b02906fcd8b0b712e46d6bddac3148d40a796aabe8c8a05f",
            "urn:narys:sir:record:d402439215c1bf472a192cb623881d64922aa10de5d418c96e0e69cb679589bd",
            "urn:narys:sir:record:deb122f7fa5470e31fcdaca893ecef905c39a093a33136deab3cc204976ff8f0"
          ]
        },
        "endpointMembers": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:08ab75d545f8d6fe8f7a1a523d70c28452c895decefa5cf6818b04cdfd75a09a",
            "urn:narys:sir:record:11f3778c36a63e8d75bda6d39646c7d401ec60da2c74a0fce8f822d4e509ffd3",
            "urn:narys:sir:record:42ff7ba62d56092134579bbe3e5d582f43c1be44af743698d0bcdf1f68581f1b",
            "urn:narys:sir:record:45a4d393a292b55bc4b9b42d491792733a56b582cdb956db6b0a887b9b73d018",
            "urn:narys:sir:record:70c0e0005f10832bff102ae11d116b34e4d4f747168469b06eaac5d930a88797",
            "urn:narys:sir:record:72969c2944c6a8cde0cb139abfac28bbf90401012b5adec6d16a700ba77537ca",
            "urn:narys:sir:record:b8cb604188c2acb3b02906fcd8b0b712e46d6bddac3148d40a796aabe8c8a05f",
            "urn:narys:sir:record:d402439215c1bf472a192cb623881d64922aa10de5d418c96e0e69cb679589bd",
            "urn:narys:sir:record:deb122f7fa5470e31fcdaca893ecef905c39a093a33136deab3cc204976ff8f0"
          ]
        },
        "contributingRecordIds": [],
        "membershipSupportIds": [],
        "facets": [],
        "supportBases": [
          "deterministic"
        ],
        "roles": [],
        "navigation": [
          {
            "kind": "open-focus",
            "anchorId": "urn:narys:sir:record:72969c2944c6a8cde0cb139abfac28bbf90401012b5adec6d16a700ba77537ca",
            "lens": "behaviour",
            "perspective": "behaviour",
            "detail": "detailed"
          },
          {
            "kind": "expand-inline",
            "anchorId": "urn:narys:sir:record:72969c2944c6a8cde0cb139abfac28bbf90401012b5adec6d16a700ba77537ca",
            "lens": "behaviour"
          }
        ],
        "disclosures": [
          {
            "reason": "opaque-interior",
            "subjectId": "urn:narys:sir:record:72969c2944c6a8cde0cb139abfac28bbf90401012b5adec6d16a700ba77537ca"
          }
        ]
      },
      "request": {
        "schemaVersion": "0.1.0-draft.3",
        "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
        "sceneId": "scene:3021f7f4da52ae6fa0c126e06b81bc635a65f2391fc806bb30cbe8d4250b18f5",
        "selection": {
          "kind": "node",
          "id": "node:fd5bb5b966497adf3dd8851d6320177e590aa108868e65acce16e1824e2dd60a"
        },
        "section": "source",
        "citation": {
          "kind": "record",
          "recordId": "urn:narys:sir:record:72969c2944c6a8cde0cb139abfac28bbf90401012b5adec6d16a700ba77537ca"
        },
        "evidenceId": "urn:narys:sir:record:0b37547a8fe85de3b2c4e3f046fb921d341ab098482a6a8c8ec0fbdda478cf44"
      },
      "resultId": "result:2be352e88ee87148e25cd38d8c121c4277f3e60c3e2cc12c7f825a5dc7096040",
      "scopeId": "scope:e7857b1e99b5187b8c37509d3ef0f7b2355aae7cda60f508eae3b91301ecd690",
      "context": {
        "kind": "contextless"
      },
      "sourceStatus": "fixture"
    },
    "path": "src/app/api/projects/[projectId]/tasks/route.ts",
    "startLine": 58,
    "highlights": [
      {
        "start": 0,
        "end": 6,
        "kind": "keyword"
      },
      {
        "start": 16,
        "end": 20,
        "kind": "function"
      },
      {
        "start": 21,
        "end": 26,
        "kind": "keyword"
      },
      {
        "start": 33,
        "end": 39,
        "kind": "function"
      },
      {
        "start": 63,
        "end": 67,
        "kind": "function"
      }
    ]
  },
  "node:b9f51b14a7aa0a5600f3b771b06bd508fa0b15163704019f4cbb13dac6ef8410": {
    "target": {
      "node": {
        "id": "node:b9f51b14a7aa0a5600f3b771b06bd508fa0b15163704019f4cbb13dac6ef8410",
        "identity": "primary",
        "kind": "ControlTransfer",
        "recordKind": "Return",
        "variant": "return",
        "primaryId": "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286",
        "label": "Return",
        "labelBasis": "registered-kind",
        "mode": "collapsed",
        "represented": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286",
            "urn:narys:sir:record:94d7ddab0b261e8406b46d89fd85f079e34d69f63ca8c37cea3d4bd03562cc8b"
          ]
        },
        "endpointMembers": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286",
            "urn:narys:sir:record:94d7ddab0b261e8406b46d89fd85f079e34d69f63ca8c37cea3d4bd03562cc8b"
          ]
        },
        "contributingRecordIds": [],
        "membershipSupportIds": [],
        "facets": [],
        "supportBases": [
          "deterministic"
        ],
        "roles": [],
        "navigation": [
          {
            "kind": "open-focus",
            "anchorId": "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286",
            "lens": "behaviour",
            "perspective": "behaviour",
            "detail": "detailed"
          },
          {
            "kind": "expand-inline",
            "anchorId": "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286",
            "lens": "behaviour"
          }
        ],
        "disclosures": [
          {
            "reason": "opaque-interior",
            "subjectId": "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286"
          }
        ],
        "parentNodeId": "node:f272128bd450feb0aa7708402fbc94634e6b9fbd6c8cfe1709a8f9ac008a1d68"
      },
      "request": {
        "schemaVersion": "0.1.0-draft.3",
        "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
        "sceneId": "scene:04928a0cfbea4c44308f85c9f8b86c59c8f7f008c1937c4f93c32fa05ce869a6",
        "selection": {
          "kind": "node",
          "id": "node:b9f51b14a7aa0a5600f3b771b06bd508fa0b15163704019f4cbb13dac6ef8410"
        },
        "section": "source",
        "citation": {
          "kind": "record",
          "recordId": "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286"
        },
        "evidenceId": "urn:narys:sir:record:8a859800cd6f0f57464d56fb2593cbf4b345921e83765022c8cb3eecc8ae877e"
      },
      "resultId": "result:5a534594fdf8d636d316a5e7bea81dd63062d413c4e0a446bdb9a0a51f828e2b",
      "scopeId": "scope:e7857b1e99b5187b8c37509d3ef0f7b2355aae7cda60f508eae3b91301ecd690",
      "context": {
        "kind": "contextless"
      },
      "sourceStatus": "fixture"
    },
    "path": "src/app/api/projects/[projectId]/tasks/route.ts",
    "startLine": 57,
    "highlights": [
      {
        "start": 0,
        "end": 6,
        "kind": "keyword"
      },
      {
        "start": 7,
        "end": 10,
        "kind": "keyword"
      },
      {
        "start": 20,
        "end": 24,
        "kind": "keyword"
      }
    ]
  },
  "node:811270adc862706f221eed6b587002d9e9fb2cbabfb28661cceed453e97f742c": {
    "target": {
      "node": {
        "id": "node:811270adc862706f221eed6b587002d9e9fb2cbabfb28661cceed453e97f742c",
        "identity": "primary",
        "kind": "Action",
        "recordKind": "Assignment",
        "variant": "assignment",
        "primaryId": "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6",
        "label": "Assignment",
        "labelBasis": "registered-kind",
        "mode": "collapsed",
        "represented": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:221841d46a0379a86ef0fb19e2d993f1b429ac56a0ffea6028985ca1a90faba6",
            "urn:narys:sir:record:418a6bc03be98ba718fe2e04d5df647cc36a511ed895e13e683879d74f6686b0",
            "urn:narys:sir:record:b4e63473fd458cb047dcb7a2b168360fa0e7c4478291c028bb22154942c7623b",
            "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6",
            "urn:narys:sir:record:cbd13f88cbb4ff7bb89b1280536dacb460b9d38d678eb425969874c155ed9646"
          ]
        },
        "endpointMembers": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:221841d46a0379a86ef0fb19e2d993f1b429ac56a0ffea6028985ca1a90faba6",
            "urn:narys:sir:record:418a6bc03be98ba718fe2e04d5df647cc36a511ed895e13e683879d74f6686b0",
            "urn:narys:sir:record:b4e63473fd458cb047dcb7a2b168360fa0e7c4478291c028bb22154942c7623b",
            "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6",
            "urn:narys:sir:record:cbd13f88cbb4ff7bb89b1280536dacb460b9d38d678eb425969874c155ed9646"
          ]
        },
        "contributingRecordIds": [],
        "membershipSupportIds": [],
        "facets": [],
        "supportBases": [
          "deterministic"
        ],
        "roles": [],
        "navigation": [
          {
            "kind": "open-focus",
            "anchorId": "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6",
            "lens": "behaviour",
            "perspective": "behaviour",
            "detail": "detailed"
          },
          {
            "kind": "expand-inline",
            "anchorId": "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6",
            "lens": "behaviour"
          }
        ],
        "disclosures": [
          {
            "reason": "opaque-interior",
            "subjectId": "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6"
          }
        ]
      },
      "request": {
        "schemaVersion": "0.1.0-draft.3",
        "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
        "sceneId": "scene:3365c99dac1207f38f795ea60e00d33461770c0432f18e0e4a8e56bde4687af6",
        "selection": {
          "kind": "node",
          "id": "node:811270adc862706f221eed6b587002d9e9fb2cbabfb28661cceed453e97f742c"
        },
        "section": "source",
        "citation": {
          "kind": "record",
          "recordId": "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6"
        },
        "evidenceId": "urn:narys:sir:record:59424ccd714c720f196a5a22fbceef9dc8a5f5a289df5a357e25d760429e9d27"
      },
      "resultId": "result:023ab9a8831cbdf8fbeb78b27b8b654501fd0302a17b31a7ea31711bf90545cd",
      "scopeId": "scope:b1914e0cba2dad0761133cd15513b9313b7e7de704bd364cad25eecc33bf2f00",
      "context": {
        "kind": "contextless"
      },
      "sourceStatus": "fixture"
    },
    "path": "src/tasks.ts",
    "startLine": 53,
    "highlights": [
      {
        "start": 7,
        "end": 12,
        "kind": "keyword"
      },
      {
        "start": 13,
        "end": 17,
        "kind": "keyword"
      },
      {
        "start": 29,
        "end": 35,
        "kind": "function"
      }
    ]
  },
  "node:dea77eda9080d103264f925654f5dfd4c64c7c3a22cdad406f9928e02385e061": {
    "target": {
      "node": {
        "id": "node:dea77eda9080d103264f925654f5dfd4c64c7c3a22cdad406f9928e02385e061",
        "identity": "primary",
        "kind": "ControlTransfer",
        "recordKind": "Return",
        "variant": "return",
        "primaryId": "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d",
        "label": "Return",
        "labelBasis": "registered-kind",
        "mode": "collapsed",
        "represented": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:494b08287f223e33e60fff58cce5b09a347340f01ddbae97eb3bbdeb065c8fca",
            "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d",
            "urn:narys:sir:record:7ecbb8e5f77ad000ec29b48827256c3e20f5c2b61d064a7bee0ecdb7c036f640"
          ]
        },
        "endpointMembers": {
          "kind": "inline",
          "ids": [
            "urn:narys:sir:record:494b08287f223e33e60fff58cce5b09a347340f01ddbae97eb3bbdeb065c8fca",
            "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d",
            "urn:narys:sir:record:7ecbb8e5f77ad000ec29b48827256c3e20f5c2b61d064a7bee0ecdb7c036f640"
          ]
        },
        "contributingRecordIds": [],
        "membershipSupportIds": [],
        "facets": [],
        "supportBases": [
          "deterministic"
        ],
        "roles": [],
        "navigation": [
          {
            "kind": "open-focus",
            "anchorId": "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d",
            "lens": "behaviour",
            "perspective": "behaviour",
            "detail": "detailed"
          },
          {
            "kind": "expand-inline",
            "anchorId": "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d",
            "lens": "behaviour"
          }
        ],
        "disclosures": [
          {
            "reason": "opaque-interior",
            "subjectId": "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d"
          }
        ]
      },
      "request": {
        "schemaVersion": "0.1.0-draft.3",
        "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
        "sceneId": "scene:3365c99dac1207f38f795ea60e00d33461770c0432f18e0e4a8e56bde4687af6",
        "selection": {
          "kind": "node",
          "id": "node:dea77eda9080d103264f925654f5dfd4c64c7c3a22cdad406f9928e02385e061"
        },
        "section": "source",
        "citation": {
          "kind": "record",
          "recordId": "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d"
        },
        "evidenceId": "urn:narys:sir:record:0752a489164440433375514e09a1bb2a3296fde992e4994b5765176c2f23a120"
      },
      "resultId": "result:023ab9a8831cbdf8fbeb78b27b8b654501fd0302a17b31a7ea31711bf90545cd",
      "scopeId": "scope:b1914e0cba2dad0761133cd15513b9313b7e7de704bd364cad25eecc33bf2f00",
      "context": {
        "kind": "contextless"
      },
      "sourceStatus": "fixture"
    },
    "path": "src/tasks.ts",
    "startLine": 54,
    "highlights": [
      {
        "start": 0,
        "end": 6,
        "kind": "keyword"
      },
      {
        "start": 12,
        "end": 18,
        "kind": "function"
      }
    ]
  }
} as const satisfies Record<string,MapInspection>;

// prettier-ignore
export const historicalResponses = [
  {
    "schemaVersion": "0.1.0-draft.3",
    "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
    "sceneId": "scene:cfd080abd0d1d0654468b4dbfb2bbfaedee4ebf6908ea2cdda31cee6f72bb751",
    "selection": {
      "kind": "node",
      "id": "node:d3e6cd01b2e6388616852f03df29bb7d41c952f2d0c6bd08cdb1e4b3c3be918e"
    },
    "scopeId": "scope:e1ccb18b6bb90cf618fb30eac957f0298a135390bd0f0624653af2f9d966c351",
    "context": {
      "kind": "contextless"
    },
    "sourceStatus": "fixture",
    "section": "source",
    "citation": {
      "kind": "record",
      "recordId": "urn:narys:sir:record:363417e1fad77f28b23fd098fcfd433e8c6fa176bdb0c32c8638736a83c1374d"
    },
    "resultId": "result:2e0bc8b2620f4b40e1ca1c41a7bf32762b725d32d7f9d1dcd24fbfe5682f9fbb",
    "data": {
      "status": "verified",
      "location": {
        "id": "urn:narys:sir:record:e4f3ac1db35bb116c2ba54d8cd778d808bd2a1bb8624d2b5d3ffacafefa1249d",
        "revisionId": "urn:narys:sir:record:86e201b8125394d44e6268233896fc9a6cdd57d5deaf3634385d2fc8359135d3",
        "repositoryIdentifier": "fixture/taskboard",
        "revisionIdentifier": "sha256:61df7fb42a603df9aa012fbf4a6f18e45f1319a10e8c608d5db6cd82681b9b82",
        "path": "src/TaskBoard.tsx",
        "fileSha256": "d47b0d104dbe6a15d2dfc51b58c0f90617a5918fd8ce7a48fb8fc2a77b45719a",
        "startLine": 18,
        "endLine": 22,
        "startByte": 602,
        "endByteExclusive": 797,
        "startColumn": 9,
        "endColumn": 4,
        "granularity": "column",
        "origin": "primary"
      },
      "excerpt": "response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/tasks`, {\n    method: 'POST',\n    headers: { 'Content-Type': 'application/json' },\n    body: JSON.stringify({ title }),\n  })"
    }
  },
  {
    "schemaVersion": "0.1.0-draft.3",
    "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
    "sceneId": "scene:cfd080abd0d1d0654468b4dbfb2bbfaedee4ebf6908ea2cdda31cee6f72bb751",
    "selection": {
      "kind": "node",
      "id": "node:4c4fc45a122b9d8d2e8ca3718bc43171c2aa06e1c02fed2ff0d3eae835693a57"
    },
    "scopeId": "scope:e1ccb18b6bb90cf618fb30eac957f0298a135390bd0f0624653af2f9d966c351",
    "context": {
      "kind": "contextless"
    },
    "sourceStatus": "fixture",
    "section": "source",
    "citation": {
      "kind": "record",
      "recordId": "urn:narys:sir:record:c107cd1b4af7d49d7f97d2d35ddf9a465b5bceb1e7bfe08d9f1ce09280bc1992"
    },
    "resultId": "result:2e0bc8b2620f4b40e1ca1c41a7bf32762b725d32d7f9d1dcd24fbfe5682f9fbb",
    "data": {
      "status": "verified",
      "location": {
        "id": "urn:narys:sir:record:b4adbfca1b85a0ba67150dd9ec9666e34cce5f744f08f81c0c409fd5a58c3085",
        "revisionId": "urn:narys:sir:record:86e201b8125394d44e6268233896fc9a6cdd57d5deaf3634385d2fc8359135d3",
        "repositoryIdentifier": "fixture/taskboard",
        "revisionIdentifier": "sha256:61df7fb42a603df9aa012fbf4a6f18e45f1319a10e8c608d5db6cd82681b9b82",
        "path": "src/TaskBoard.tsx",
        "fileSha256": "d47b0d104dbe6a15d2dfc51b58c0f90617a5918fd8ce7a48fb8fc2a77b45719a",
        "startLine": 23,
        "endLine": 23,
        "startByte": 801,
        "endByteExclusive": 860,
        "startColumn": 3,
        "endColumn": 61,
        "granularity": "column",
        "origin": "primary"
      },
      "excerpt": "if (!response.ok) throw new Error('Could not create task');"
    }
  },
  {
    "schemaVersion": "0.1.0-draft.3",
    "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
    "sceneId": "scene:a98ec2c3c888a77fd6cfeafb1e8ee5e1047a9ab5b893259276bb85c9950b92f9",
    "selection": {
      "kind": "node",
      "id": "node:4e5c25ebc62073b8f49f2b779f065c8fb17411b6c85c3d03f1c24679d82e79f2"
    },
    "scopeId": "scope:e1ccb18b6bb90cf618fb30eac957f0298a135390bd0f0624653af2f9d966c351",
    "context": {
      "kind": "contextless"
    },
    "sourceStatus": "fixture",
    "section": "source",
    "citation": {
      "kind": "record",
      "recordId": "urn:narys:sir:record:4180f52db40a7acb4dfd3ce4f10023a3b1f0d369d548e27fe8ee64e0f5ad3e2f"
    },
    "resultId": "result:0023bd20443581269a04a45bd79934bcb86c2dcd1247a1c2a3c0fb8d57de834f",
    "data": {
      "status": "verified",
      "location": {
        "id": "urn:narys:sir:record:fef8e6d267f0923f29efff5c3d13416fba1dd37370441830a3bd426bb373c6e0",
        "revisionId": "urn:narys:sir:record:86e201b8125394d44e6268233896fc9a6cdd57d5deaf3634385d2fc8359135d3",
        "repositoryIdentifier": "fixture/taskboard",
        "revisionIdentifier": "sha256:61df7fb42a603df9aa012fbf4a6f18e45f1319a10e8c608d5db6cd82681b9b82",
        "path": "src/TaskBoard.tsx",
        "fileSha256": "d47b0d104dbe6a15d2dfc51b58c0f90617a5918fd8ce7a48fb8fc2a77b45719a",
        "startLine": 23,
        "endLine": 23,
        "startByte": 819,
        "endByteExclusive": 860,
        "startColumn": 21,
        "endColumn": 61,
        "granularity": "column",
        "origin": "primary"
      },
      "excerpt": "throw new Error('Could not create task');"
    }
  },
  {
    "schemaVersion": "0.1.0-draft.3",
    "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
    "sceneId": "scene:3021f7f4da52ae6fa0c126e06b81bc635a65f2391fc806bb30cbe8d4250b18f5",
    "selection": {
      "kind": "node",
      "id": "node:ff9884e7ceb435b3da08804bd0d25934e3b273e3380b69becafdbef19c463db3"
    },
    "scopeId": "scope:e7857b1e99b5187b8c37509d3ef0f7b2355aae7cda60f508eae3b91301ecd690",
    "context": {
      "kind": "contextless"
    },
    "sourceStatus": "fixture",
    "section": "source",
    "citation": {
      "kind": "record",
      "recordId": "urn:narys:sir:record:05d4027d10097a9d1a9645b5016c3835475380310e5d0d36430fc857eb05ead6"
    },
    "resultId": "result:2be352e88ee87148e25cd38d8c121c4277f3e60c3e2cc12c7f825a5dc7096040",
    "data": {
      "status": "verified",
      "location": {
        "id": "urn:narys:sir:record:07c1960a65e32b59787c7a8b04c95693c03a47486f40dc18f21e9335236cb665",
        "revisionId": "urn:narys:sir:record:86e201b8125394d44e6268233896fc9a6cdd57d5deaf3634385d2fc8359135d3",
        "repositoryIdentifier": "fixture/taskboard",
        "revisionIdentifier": "sha256:61df7fb42a603df9aa012fbf4a6f18e45f1319a10e8c608d5db6cd82681b9b82",
        "path": "src/app/api/projects/[projectId]/tasks/route.ts",
        "fileSha256": "a9a86daae88a242701934f652b24c4a1767336cf15d566caf6c225d4c21c0334",
        "startLine": 49,
        "endLine": 49,
        "startByte": 1857,
        "endByteExclusive": 1917,
        "startColumn": 9,
        "endColumn": 68,
        "granularity": "column",
        "origin": "primary"
      },
      "excerpt": "input: unknown = await request.json().catch(() => undefined)"
    }
  },
  {
    "schemaVersion": "0.1.0-draft.3",
    "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
    "sceneId": "scene:3021f7f4da52ae6fa0c126e06b81bc635a65f2391fc806bb30cbe8d4250b18f5",
    "selection": {
      "kind": "node",
      "id": "node:f4286614c5ea3692f1eb19d58a348e2368c903f7335ab36163f5ca768d7566f9"
    },
    "scopeId": "scope:e7857b1e99b5187b8c37509d3ef0f7b2355aae7cda60f508eae3b91301ecd690",
    "context": {
      "kind": "contextless"
    },
    "sourceStatus": "fixture",
    "section": "source",
    "citation": {
      "kind": "record",
      "recordId": "urn:narys:sir:record:f9d93b705fa9dd891704d1aae0ac635cf479d4031313d03fdd852a28eacccd64"
    },
    "resultId": "result:2be352e88ee87148e25cd38d8c121c4277f3e60c3e2cc12c7f825a5dc7096040",
    "data": {
      "status": "verified",
      "location": {
        "id": "urn:narys:sir:record:6db24c82a430e5d2928689f2ebf4f26acf3bf712b87cb030c59f6acac9441e2b",
        "revisionId": "urn:narys:sir:record:86e201b8125394d44e6268233896fc9a6cdd57d5deaf3634385d2fc8359135d3",
        "repositoryIdentifier": "fixture/taskboard",
        "revisionIdentifier": "sha256:61df7fb42a603df9aa012fbf4a6f18e45f1319a10e8c608d5db6cd82681b9b82",
        "path": "src/app/api/projects/[projectId]/tasks/route.ts",
        "fileSha256": "a9a86daae88a242701934f652b24c4a1767336cf15d566caf6c225d4c21c0334",
        "startLine": 50,
        "endLine": 57,
        "startByte": 1921,
        "endByteExclusive": 2122,
        "startColumn": 3,
        "endColumn": 47,
        "granularity": "column",
        "origin": "primary"
      },
      "excerpt": "if (\n    typeof input !== 'object' ||\n    input === null ||\n    !('title' in input) ||\n    typeof input.title !== 'string' ||\n    !input.title.trim()\n  )\n    return new Response(null, { status: 400 });"
    }
  },
  {
    "schemaVersion": "0.1.0-draft.3",
    "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
    "sceneId": "scene:3021f7f4da52ae6fa0c126e06b81bc635a65f2391fc806bb30cbe8d4250b18f5",
    "selection": {
      "kind": "node",
      "id": "node:fd5bb5b966497adf3dd8851d6320177e590aa108868e65acce16e1824e2dd60a"
    },
    "scopeId": "scope:e7857b1e99b5187b8c37509d3ef0f7b2355aae7cda60f508eae3b91301ecd690",
    "context": {
      "kind": "contextless"
    },
    "sourceStatus": "fixture",
    "section": "source",
    "citation": {
      "kind": "record",
      "recordId": "urn:narys:sir:record:72969c2944c6a8cde0cb139abfac28bbf90401012b5adec6d16a700ba77537ca"
    },
    "resultId": "result:2be352e88ee87148e25cd38d8c121c4277f3e60c3e2cc12c7f825a5dc7096040",
    "data": {
      "status": "verified",
      "location": {
        "id": "urn:narys:sir:record:0b37547a8fe85de3b2c4e3f046fb921d341ab098482a6a8c8ec0fbdda478cf44",
        "revisionId": "urn:narys:sir:record:86e201b8125394d44e6268233896fc9a6cdd57d5deaf3634385d2fc8359135d3",
        "repositoryIdentifier": "fixture/taskboard",
        "revisionIdentifier": "sha256:61df7fb42a603df9aa012fbf4a6f18e45f1319a10e8c608d5db6cd82681b9b82",
        "path": "src/app/api/projects/[projectId]/tasks/route.ts",
        "fileSha256": "a9a86daae88a242701934f652b24c4a1767336cf15d566caf6c225d4c21c0334",
        "startLine": 58,
        "endLine": 58,
        "startByte": 2125,
        "endByteExclusive": 2214,
        "startColumn": 3,
        "endColumn": 91,
        "granularity": "column",
        "origin": "primary"
      },
      "excerpt": "return Response.json(await tasks.create(projectId, input.title.trim()), { status: 201 });"
    }
  },
  {
    "schemaVersion": "0.1.0-draft.3",
    "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
    "sceneId": "scene:04928a0cfbea4c44308f85c9f8b86c59c8f7f008c1937c4f93c32fa05ce869a6",
    "selection": {
      "kind": "node",
      "id": "node:b9f51b14a7aa0a5600f3b771b06bd508fa0b15163704019f4cbb13dac6ef8410"
    },
    "scopeId": "scope:e7857b1e99b5187b8c37509d3ef0f7b2355aae7cda60f508eae3b91301ecd690",
    "context": {
      "kind": "contextless"
    },
    "sourceStatus": "fixture",
    "section": "source",
    "citation": {
      "kind": "record",
      "recordId": "urn:narys:sir:record:5492797fb8bc0d8d98ae40d7e15559a50bf1e5482e00252867302643931f1286"
    },
    "resultId": "result:5a534594fdf8d636d316a5e7bea81dd63062d413c4e0a446bdb9a0a51f828e2b",
    "data": {
      "status": "verified",
      "location": {
        "id": "urn:narys:sir:record:8a859800cd6f0f57464d56fb2593cbf4b345921e83765022c8cb3eecc8ae877e",
        "revisionId": "urn:narys:sir:record:86e201b8125394d44e6268233896fc9a6cdd57d5deaf3634385d2fc8359135d3",
        "repositoryIdentifier": "fixture/taskboard",
        "revisionIdentifier": "sha256:61df7fb42a603df9aa012fbf4a6f18e45f1319a10e8c608d5db6cd82681b9b82",
        "path": "src/app/api/projects/[projectId]/tasks/route.ts",
        "fileSha256": "a9a86daae88a242701934f652b24c4a1767336cf15d566caf6c225d4c21c0334",
        "startLine": 57,
        "endLine": 57,
        "startByte": 2079,
        "endByteExclusive": 2122,
        "startColumn": 5,
        "endColumn": 47,
        "granularity": "column",
        "origin": "primary"
      },
      "excerpt": "return new Response(null, { status: 400 });"
    }
  },
  {
    "schemaVersion": "0.1.0-draft.3",
    "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
    "sceneId": "scene:3365c99dac1207f38f795ea60e00d33461770c0432f18e0e4a8e56bde4687af6",
    "selection": {
      "kind": "node",
      "id": "node:811270adc862706f221eed6b587002d9e9fb2cbabfb28661cceed453e97f742c"
    },
    "scopeId": "scope:b1914e0cba2dad0761133cd15513b9313b7e7de704bd364cad25eecc33bf2f00",
    "context": {
      "kind": "contextless"
    },
    "sourceStatus": "fixture",
    "section": "source",
    "citation": {
      "kind": "record",
      "recordId": "urn:narys:sir:record:c3b108cc21f92fd66bf6788b901bd7480f52313c79b0456b550a7cd73c1c8cd6"
    },
    "resultId": "result:023ab9a8831cbdf8fbeb78b27b8b654501fd0302a17b31a7ea31711bf90545cd",
    "data": {
      "status": "verified",
      "location": {
        "id": "urn:narys:sir:record:59424ccd714c720f196a5a22fbceef9dc8a5f5a289df5a357e25d760429e9d27",
        "revisionId": "urn:narys:sir:record:86e201b8125394d44e6268233896fc9a6cdd57d5deaf3634385d2fc8359135d3",
        "repositoryIdentifier": "fixture/taskboard",
        "revisionIdentifier": "sha256:61df7fb42a603df9aa012fbf4a6f18e45f1319a10e8c608d5db6cd82681b9b82",
        "path": "src/tasks.ts",
        "fileSha256": "7c2a85718d69715aef6e239ce8920ec2b348b66b38dbaf170b9c9a2a28d5f23f",
        "startLine": 53,
        "endLine": 53,
        "startByte": 1344,
        "endByteExclusive": 1397,
        "startColumn": 11,
        "endColumn": 63,
        "granularity": "column",
        "origin": "primary"
      },
      "excerpt": "task = await this.repository.create(projectId, title)"
    }
  },
  {
    "schemaVersion": "0.1.0-draft.3",
    "snapshotId": "urn:narys:sir:snapshot:2445e6c4cb71f516f792d918b63cf450b73ca7f5773a5271c8bc97aa2c4d41a4",
    "sceneId": "scene:3365c99dac1207f38f795ea60e00d33461770c0432f18e0e4a8e56bde4687af6",
    "selection": {
      "kind": "node",
      "id": "node:dea77eda9080d103264f925654f5dfd4c64c7c3a22cdad406f9928e02385e061"
    },
    "scopeId": "scope:b1914e0cba2dad0761133cd15513b9313b7e7de704bd364cad25eecc33bf2f00",
    "context": {
      "kind": "contextless"
    },
    "sourceStatus": "fixture",
    "section": "source",
    "citation": {
      "kind": "record",
      "recordId": "urn:narys:sir:record:5796309f5f8f3a0a522d59972224002d287e29a393b66c35fe3599464406240d"
    },
    "resultId": "result:023ab9a8831cbdf8fbeb78b27b8b654501fd0302a17b31a7ea31711bf90545cd",
    "data": {
      "status": "verified",
      "location": {
        "id": "urn:narys:sir:record:0752a489164440433375514e09a1bb2a3296fde992e4994b5765176c2f23a120",
        "revisionId": "urn:narys:sir:record:86e201b8125394d44e6268233896fc9a6cdd57d5deaf3634385d2fc8359135d3",
        "repositoryIdentifier": "fixture/taskboard",
        "revisionIdentifier": "sha256:61df7fb42a603df9aa012fbf4a6f18e45f1319a10e8c608d5db6cd82681b9b82",
        "path": "src/tasks.ts",
        "fileSha256": "7c2a85718d69715aef6e239ce8920ec2b348b66b38dbaf170b9c9a2a28d5f23f",
        "startLine": 54,
        "endLine": 54,
        "startByte": 1403,
        "endByteExclusive": 1424,
        "startColumn": 5,
        "endColumn": 25,
        "granularity": "column",
        "origin": "primary"
      },
      "excerpt": "return task.fields();"
    }
  }
] as const satisfies readonly Extract<ScopedInspectorResponse, { section: 'source' }>[];

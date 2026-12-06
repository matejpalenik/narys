# Software taxonomy

A class describes a kind of knowledge, not necessarily a visible canvas node. Class membership may be multiple; role claims are not structural subclasses.

| Class | Direct superclass(es) | IRI |
|---|---|---|
| Software structural element | owl:Thing | `urn:uuid:410be4dc-84af-59b0-a513-558d49fd6afc` |
| Software system | Software structural element | `urn:uuid:80313391-06c7-56a1-a9f3-c79a7045f9da` |
| Software application | Software structural element | `urn:uuid:29a5083a-3ec1-535d-ae49-350a1360f85e` |
| Software component | Software structural element | `urn:uuid:55229018-c9f7-5202-8fea-770679e9d9b2` |
| Software resource | Software structural element | `urn:uuid:3b9931b9-0b3f-5f96-9052-e1fdbc5400a2` |
| Data resource | Software resource | `urn:uuid:acb1f68c-be99-5afe-8454-68a463a7270c` |
| Source module | Software structural element | `urn:uuid:d9f35ca4-3d08-4456-ae6a-089aab0212eb` |
| Type declaration | Software structural element | `urn:uuid:e7d8ec60-6725-58c6-b636-64c976e402c7` |
| Class declaration | Type declaration | `urn:uuid:6bc181cf-6a0e-5c70-8bbc-659e95f831bc` |
| Interface declaration | Type declaration | `urn:uuid:9e7076f6-b7e4-58e1-8e3b-e7b4d26a257a` |
| Callable | Software structural element | `urn:uuid:ccbcb801-8a62-46da-9ad1-02435b70ac16` |
| Operation | owl:Thing | `urn:uuid:d728308f-44c2-5299-be7b-c8102e7b4fba` |
| Operation input | owl:Thing | `urn:uuid:ea555054-a41a-4cf6-8d16-8b7935b2170d` |
| Declared outcome | owl:Thing | `urn:uuid:097bbaf6-17a5-4492-95c2-d9a7aa61ca4b` |
| Data field | owl:Thing | `urn:uuid:2d932464-1075-5e3a-9b29-949ef15f85c4` |
| Behavior element | owl:Thing | `urn:uuid:95f8e8ba-d378-5c32-aba2-1aaf343e8e9b` |
| Behavior region | Behavior element | `urn:uuid:59435c16-d35c-538d-ab34-5e11a362e38e` |
| Sequence | Behavior region | `urn:uuid:c21cd23b-6da0-571a-8055-befe9e67aaf9` |
| Loop | Behavior region | `urn:uuid:85292381-ff7f-5bd6-9f60-1c0d0dc4c5c4` |
| Collection iteration | Loop | `urn:uuid:50b96a40-60ee-56d1-9176-fe6522bd9f3f` |
| Decision | Behavior region | `urn:uuid:68373f17-9f60-5869-bb76-d5400ada55ba` |
| Multi-way selection | Behavior region | `urn:uuid:cb2f9d7d-67fc-55f0-82c0-ffac9408c90d` |
| Branch region | Behavior region | `urn:uuid:67ad242c-a164-5de6-87eb-039567c2826c` |
| Exception boundary | Behavior region | `urn:uuid:e98a212a-778e-5f60-b767-f2ec7ee867c6` |
| Catch clause | Behavior region | `urn:uuid:d4daa12f-2a31-54e9-9e11-6577ad570c22` |
| Finally clause | Behavior region | `urn:uuid:a879b455-9a64-5c6b-bef5-46b7c713d9ad` |
| Control-flow endpoint | owl:Thing | `urn:uuid:242b5c2f-e853-5fc2-a874-0f23914980d8` |
| Action | Behavior element, Control-flow endpoint | `urn:uuid:210c3511-13a6-5e1b-a22f-0c512f9e11fa` |
| Call site | Action | `urn:uuid:bbe5eaaf-513f-4f04-acac-224d898608cd` |
| Assignment | Action | `urn:uuid:051c6028-e8b8-5fdb-aca2-26d7a50ce2e1` |
| Evaluation | Action | `urn:uuid:af3dff05-45dc-53dc-87f4-277d75bb3761` |
| Return | Action | `urn:uuid:39148f14-deec-5def-9ad1-f8c9c98c2db1` |
| Throw | Action | `urn:uuid:4e231471-152d-56b5-bf91-21804a992377` |
| Break | Action | `urn:uuid:06088b2a-60d2-56e0-9e20-b6c6cedc048e` |
| Continue | Action | `urn:uuid:614349b5-a656-5a8e-afda-caeabacd0799` |
| Await | Action | `urn:uuid:4378d405-4e01-540f-aa35-9ca3437cbe75` |
| Control point | Control-flow endpoint | `urn:uuid:8a8d8e45-6b2e-5809-ad55-64efbdecbaa2` |
| Control-flow transition | owl:Thing | `urn:uuid:b813eb0e-5469-5ea3-b5f5-1904b613aee4` |
| Guard condition | owl:Thing | `urn:uuid:622fcae8-bcb4-48b9-a6d7-a505e32d64d3` |
| Behavior path | owl:Thing | `urn:uuid:a9026693-3623-46f8-82cd-5bd4d597b7bb` |
| Semantic role | owl:Thing | `urn:uuid:b702e704-ab65-536c-9989-064381bd4a91` |
| Semantic role claim | owl:Thing | `urn:uuid:41637ff1-850c-543c-aa0d-ef1e71195483` |
| Effect claim | owl:Thing | `urn:uuid:df8ca58d-b01c-545a-bd98-280ec4268181` |
| Behavior group | owl:Thing | `urn:uuid:77f144d3-543c-5b75-bdc6-dcf6c97325f1` |
| Written callable reference | owl:Thing | `urn:uuid:96016e91-2710-4441-a385-2e2ec9f191d7` |
| Written call target reference | Written callable reference | `urn:uuid:7a751fd7-59e8-423c-9689-ccea9c664d53` |
| Target binding | owl:Thing | `urn:uuid:e1f3d99c-5980-45b4-9dd3-2b210b5d0f3c` |
| Source revision | owl:Thing | `urn:uuid:6ffdb784-c1e2-4c6d-bde8-1c647ed101d2` |
| Source span | owl:Thing | `urn:uuid:33d3fd7d-c870-4af8-a8fd-0f11cc5e1e40` |
| Analysis gap | owl:Thing | `urn:uuid:ab1e8f1d-426f-5721-bd15-e7f094511388` |
| Written module reference | owl:Thing | `urn:uuid:d87a813a-ab83-4e5d-86aa-a6feff4c3439` |
| Module reference resolution | owl:Thing | `urn:uuid:46a9fd73-19e9-450a-9de8-fb1804cd01df` |

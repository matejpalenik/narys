import type { OntologyModule } from '../../domain/ontology-selection';

// These additional shape pins identify the authored files in the approved federation archive.
// The manifest supplies the later Software and Next.js shape pins where those were revised.
export const additionalShapes: Readonly<Partial<Record<OntologyModule, string>>> = Object.freeze({
  backend: '8837a96cc5a4e226dfe47c7e12c01a8fd66d5f7ee996e72dd22d504bb7c8127b',
  frontend: 'd1fd3437566b80d50f94b0d10069ab580b85f4dae5438371c3a37153cbfe6ab9',
  sql_database: 'e58d70b0243d9f51d47697558affbf5d40ee6bc2d0ec045f15f0dd03738b4b7a',
  auth: 'f18c5b334b9e5df4564d85766bd485ef0a3053636dd14a7b286feccf9987b1cd',
  backend_sql_bridge: '17a710702365abf6c36197c6320ad42cc8f742c7a8175ba72acc25ebe7544412',
  frontend_backend_bridge: 'ac9ab99217fb0eafb0c32b60c7683e3cf8900fd5fdc42749be14d70cce950d63',
  auth_backend_bridge: '0e4d1fdbc6dca44ceddee93e0408721f703ab90cdc8ab7b50db08455fb51d10e',
});

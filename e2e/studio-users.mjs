// The stand-in Sanity project's people (e2e/fake-sanity.mjs), one per Sanity role, all synthetic. The Studio signs in
// with a token in its address (#token=..., at least 32 characters), the way Sanity's own sign-in hands it one.
export const STUDIO_USERS = [
  { token: "e2e-studio-administrator-000000000000000", id: "pAdmin0001", name: "Ada Admin", role: "administrator" },
  { token: "e2e-studio-editor-00000000000000000000000", id: "pPublisher01", name: "Pat Publisher", role: "editor" },
  { token: "e2e-studio-contributor-000000000000000000", id: "pWriter0001", name: "Wren Writer", role: "contributor" },
  { token: "e2e-studio-viewer-00000000000000000000000", id: "pViewer0001", name: "Val Viewer", role: "viewer" },
];

export const studioUser = (role) => STUDIO_USERS.find((user) => user.role === role);

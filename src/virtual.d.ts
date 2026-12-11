// What vite.config.ts makes up when the page is built.
declare module "virtual:changelog" {
  const releases: import("../shared/update").Release[];
  export default releases;
}

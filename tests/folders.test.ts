import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { PUT } from "../app/api/folders/[id]/route";
import { freshDb, type TestDb } from "./helpers/db";

let db: TestDb;

before(async () => {
  db = await freshDb();
});
after(async () => db.close());

test("folders are created in order and can be renamed", async () => {
  const work = await db.store.addFolder({ name: "Work" });
  const home = await db.store.addFolder({ name: "Home" });
  assert.ok(home.sortOrder > work.sortOrder);
  const renamed = await db.store.renameFolder(home.id, "Personal");
  assert.equal(renamed?.name, "Personal");
  const names = (await db.store.listFolders()).map((f) => f.name);
  assert.deepEqual(names.slice(-2), ["Work", "Personal"]);
});

test("a project can be filed, moved out, and survives its folder being deleted", async () => {
  const folder = await db.store.addFolder({ name: "Clients" });
  const { project } = await db.store.addProject({ name: "Acme", folderId: folder.id });
  assert.equal(project.folderId, folder.id);

  const unfiled = await db.store.updateProject(project.id, { folderId: "" });
  assert.equal(unfiled?.folderId, undefined);

  await db.store.updateProject(project.id, { folderId: folder.id });
  assert.equal(await db.store.deleteFolder(folder.id), true);
  const after = await db.store.getProject(project.id);
  assert.ok(after, "project still exists");
  assert.equal(after.folderId, undefined);
});

test("a deleted folder can be put back in its place, with the projects it held", async () => {
  const first = await db.store.addFolder({ name: "First" });
  const second = await db.store.addFolder({ name: "Second" });
  const { project: kept } = await db.store.addProject({ name: "Kept", folderId: first.id });
  const { project: moved } = await db.store.addProject({ name: "Moved", folderId: first.id });
  await db.store.deleteFolder(first.id);
  // Filed somewhere else since: that choice stands.
  await db.store.updateProject(moved.id, { folderId: second.id });

  const back = await db.store.restoreFolder(first.id, {
    name: first.name,
    sortOrder: first.sortOrder,
    projectIds: [kept.id, moved.id],
  });
  assert.equal(back.id, first.id);
  const order = (await db.store.listFolders()).map((f) => f.id);
  assert.ok(order.indexOf(first.id) < order.indexOf(second.id));
  assert.equal((await db.store.getProject(kept.id))?.folderId, first.id);
  assert.equal((await db.store.getProject(moved.id))?.folderId, second.id);
});

test("PUT /api/folders/[id] puts a folder back and refuses a bad body", async () => {
  const folder = await db.store.addFolder({ name: "Clinic" });
  await db.store.deleteFolder(folder.id);
  const put = (body: unknown) =>
    PUT(new Request("https://app.test/api/folders/x", { method: "PUT", body: JSON.stringify(body) }), {
      params: Promise.resolve({ id: folder.id }),
    });
  assert.equal((await put({ name: "Clinic", sortOrder: -1, projectIds: [] })).status, 400);
  assert.equal((await put({ name: "Clinic", sortOrder: 0, projectIds: "all" })).status, 400);
  const res = await put({ name: "Clinic", sortOrder: folder.sortOrder, projectIds: [] });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).id, folder.id);
});

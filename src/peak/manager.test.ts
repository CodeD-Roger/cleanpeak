import { describe, expect, it } from "vitest";
import { byFolder, leaves, searchItems, sortItems, type MItem } from "./Manager";

const files = [
  { id: "1", path: "C:\\U\\Temp\\a\\x.tmp", size: 5 },
  { id: "2", path: "C:\\U\\Temp\\a\\b\\y.tmp", size: 7 },
  { id: "3", path: "C:\\U\\Temp\\z.log", size: 1 },
  { id: "4", path: "C:\\U\\Temp\\seul\\w.log", size: 2 },
];
const tree = () => byFolder(files, (f) => f.path, (f, name): MItem => ({ id: f.id, name, size: f.size }));

describe("lignes du gestionnaire", () => {
  it("range par premier dossier sous la racine commune, sans perdre ni doubler un fichier", () => {
    const t = tree();
    expect(t.map((i) => [i.name, i.size, i.children?.length ?? 0])).toEqual([["a", 12, 2], ["z.log", 1, 0], ["seul\\w.log", 2, 0]]);
    expect(leaves(t).map((i) => i.id).sort()).toEqual(["1", "2", "3", "4"]);
    expect(byFolder([], (f: { path: string }) => f.path, () => ({ id: "", name: "" }))).toEqual([]);
    expect(byFolder([files[0]!], (f) => f.path, (f, name) => ({ id: f.id, name })).map((i) => i.name)).toEqual(["x.tmp"]);
  });
  it("trie et cherche jusque dans les dossiers", () => {
    expect(sortItems(tree(), "size", "fr").map((i) => i.size)).toEqual([12, 2, 1]);
    expect(sortItems(tree(), "size", "fr")[0]!.children!.map((i) => i.id)).toEqual(["2", "1"]);
    expect(leaves(searchItems(tree(), "Y.TMP")).map((i) => i.id)).toEqual(["2"]);
    expect(searchItems(tree(), "absent")).toEqual([]);
  });
});

// Keep small summaries separate from the project text. Opening a list must
// not deserialize every island. Both stores commit or roll back together.
export function browserStore(view) {
  let connection;
  function connect() {
    if (!connection) {
      connection = new Promise((resolve, reject) => {
        const request = view.indexedDB.open('mobuild.projects', 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore('recent', { keyPath: 'id' });
          request.result.createObjectStore('copies');
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(Error('请关闭其他版本的莫建后重试'));
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => {
            db.close();
            connection = null;
          };
          db.onclose = () => (connection = null);
          resolve(db);
        };
      }).catch((error) => {
        connection = null;
        throw error;
      });
    }
    return connection;
  }

  async function transact(mode, id, apply) {
    const db = await connect();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['recent', 'copies'], mode);
      const recent = tx.objectStore('recent');
      const copies = tx.objectStore('copies');
      const query = id ? recent.get(id) : recent.getAll();
      let result;
      query.onsuccess = () => {
        try {
          result = apply(query.result, recent, copies);
        } catch (error) {
          tx.abort();
          reject(error);
        }
      };
      tx.onabort = () => reject(tx.error || Error('浏览器存储已中断'));
      tx.oncomplete = () => resolve(result);
    });
  }

  function erase(id, recent, copies) {
    recent.delete(id);
    copies.delete([id, 'saved']);
    copies.delete([id, 'draft']);
  }
  const latest = (a, b) => b.used - a.used;
  // Several imports can commit in one clock tick. Order by the transaction,
  // keeping the real edit time in the summary for display.
  const nextUse = (all) => all.reduce((n, item) => Math.max(n, item.used + 1), Date.now());
  function list() {
    return transact('readonly', null, (all) => all.sort(latest));
  }
  function read(id) {
    return transact('readonly', id, (record, recent, copies) => {
      if (!record) throw Error('此副本已移除，请重新打开项目文件');
      const get = copies.get([id, record.draft ? 'draft' : 'saved']);
      get.onsuccess = () => (record.text = get.result);
      return record;
    });
  }
  function write(ref, { summary, text, draft, recover, initial, manual }) {
    return transact('readwrite', null, (all, recent, copies) => {
      const previous = all.find((item) => item.id === ref?.id);
      // Two browser windows can edit one snapshot. Fork the second writer
      // instead of overwriting work committed by the first one.
      const record =
        previous && previous.version === ref.version ? previous : { id: newId(), version: 0 };
      record.version++;
      record.used = nextUse(all);
      record.recover = recover;
      if (manual) record.manual = true;
      if (draft && initial) {
        record.saved = initial.saved;
        copies.put(initial.text, [record.id, 'saved']);
      } else if (!draft) {
        delete record.draft;
        copies.delete([record.id, 'draft']);
      }
      const slot = draft ? 'draft' : 'saved';
      record[slot] = summary;
      copies.put(text, [record.id, slot]);
      recent.put(record);
      // A manual save or draft may be the only copy of the user's work.
      for (const old of all
        .filter((item) => item !== record)
        .sort(latest)
        .slice(9)) {
        if (!old.manual && !old.draft) erase(old.id, recent, copies);
      }
      return { id: record.id, version: record.version };
    });
  }
  function touch(ref, owner) {
    return transact('readwrite', null, (all, recent) => {
      const record = all.find((item) => item.id === ref.id);
      if (record?.version !== ref.version) return;
      record.used = nextUse(all);
      if (record.draft) record.recover = owner;
      recent.put(record);
    });
  }
  function update(ref, operation) {
    return transact('readwrite', ref.id, (record, recent, copies) => {
      if (operation === 'dismiss' && record?.recover !== ref.recover) return;
      if (!record || record.version !== ref.version) {
        if (operation === 'dismiss') return;
        throw Error('其他窗口已更新此项目，请重新查看最近打开的项目');
      }
      if (operation === 'remove' || (operation === 'discard' && !record.saved)) {
        erase(record.id, recent, copies);
        return;
      }
      if (operation === 'discard') {
        copies.delete([record.id, 'draft']);
        delete record.draft;
        record.version++;
      }
      record.recover = false;
      recent.put(record);
    });
  }
  return { list, read, write, touch, update };
}

export function newId() {
  return crypto.getRandomValues(new Uint32Array(4)).join('-');
}

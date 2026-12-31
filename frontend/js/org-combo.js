// Reusable Typing + Dropdown (Searchable Combobox) and Cascading Org Hierarchy helper
(function (window) {
  "use strict";

  function escapeHtml(str) {
    if (window.NEAStore && typeof window.NEAStore.escapeHtml === "function") {
      return window.NEAStore.escapeHtml(str);
    }
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /**
   * Bind a typing + dropdown combobox on an <input> + hidden <input> + .combo-list.
   * Preserves any legacy/dummy text value when no matching ID is selected.
   */
  function attachCombo(config) {
    var input = document.getElementById(config.inputId);
    var hidden = document.getElementById(config.hiddenId);
    var listEl = document.getElementById(config.listId);
    if (!input || !hidden || !listEl) return null;

    var items = [];
    var allLabel = config.allLabel || null;

    function render(query) {
      var q = String(query || "").trim().toLowerCase();
      var html = "";
      if (allLabel) {
        html +=
          '<div class="combo-item" data-id="" data-label="">' +
          "<strong>" + escapeHtml(allLabel) + "</strong>" +
          "</div>";
      }
      var matched = items.filter(function (it) {
        if (!q) return true;
        return (
          String(it.name || "").toLowerCase().indexOf(q) !== -1 ||
          String(it.code || "").toLowerCase().indexOf(q) !== -1 ||
          String(it.email || "").toLowerCase().indexOf(q) !== -1 ||
          String(it.username_ref || "").toLowerCase().indexOf(q) !== -1
        );
      });
      if (matched.length === 0) {
        html += '<div class="combo-empty">No matching units found</div>';
      } else {
        matched.slice(0, 80).forEach(function (it) {
          var sub = it.code ? " (" + escapeHtml(it.code) + ")" : "";
          html +=
            '<div class="combo-item" data-id="' +
            escapeHtml(it.id) +
            '" data-label="' +
            escapeHtml(it.name) +
            '">' +
            "<strong>" + escapeHtml(it.name) + "</strong>" +
            (sub ? "<span>" + sub + "</span>" : "") +
            "</div>";
        });
      }
      listEl.innerHTML = html;
      listEl.classList.add("open");
    }

    function selectItem(id, label) {
      hidden.value = id ? String(id) : "";
      input.value = label || "";
      listEl.classList.remove("open");
      if (typeof config.onChange === "function") {
        config.onChange(hidden.value, input.value);
      }
    }

    input.addEventListener("focus", function () {
      render(input.value);
    });

    input.addEventListener("input", function () {
      // Clear selected ID when user types custom/new search text
      if (hidden.value) {
        hidden.value = "";
      }
      render(input.value);
      if (typeof config.onInput === "function") {
        config.onInput(input.value, hidden.value);
      }
      if (!input.value.trim() && typeof config.onChange === "function") {
        config.onChange("", "");
      }
    });

    listEl.addEventListener("mousedown", function (e) {
      var item = e.target.closest(".combo-item");
      if (!item) return;
      e.preventDefault();
      selectItem(item.getAttribute("data-id"), item.getAttribute("data-label"));
    });

    document.addEventListener("click", function (e) {
      if (!input.contains(e.target) && !listEl.contains(e.target)) {
        listEl.classList.remove("open");
      }
    });

    return {
      setItems: function (newItems) {
        items = Array.isArray(newItems) ? newItems : [];
      },
      setValue: function (id, label) {
        hidden.value = id ? String(id) : "";
        if (label !== undefined) {
          input.value = label || "";
        } else if (id) {
          var found = items.find(function (it) {
            return String(it.id) === String(id);
          });
          input.value = found ? found.name : "";
        } else {
          input.value = "";
        }
      },
      getValue: function () {
        return hidden.value || "";
      },
      getText: function () {
        return input.value.trim();
      }
    };
  }

  /**
   * Create a 4-level cascading Directorate -> Department -> Branch -> Sub Branch
   * typing + dropdown controller.
   */
  async function createCascade(opts) {
    var scopeQuery = opts.scopeAll ? "&scope=all" : "";
    var cascadeCache = Object.create(null);
    function cachedGet(url) {
      if (Object.prototype.hasOwnProperty.call(cascadeCache, url)) {
        return Promise.resolve(cascadeCache[url]);
      }
      return window.NEAApi.get(url).then(function (data) {
        cascadeCache[url] = data;
        return data;
      });
    }

    var dirCombo = attachCombo({
      inputId: opts.dirInputId,
      hiddenId: opts.dirHiddenId,
      listId: opts.dirListId,
      allLabel: opts.allLabel ? "All Directorates" : null,
      onChange: async function (dirId) {
        deptCombo.setValue("", "");
        branchCombo.setValue("", "");
        subCombo.setValue("", "");
        branchCombo.setItems([]);
        subCombo.setItems([]);
        if (dirId) {
          var depts = await cachedGet(
            "/employees/org/departments/?directorate=" + dirId + "&active_only=1" + scopeQuery
          );
          deptCombo.setItems(depts);
        } else {
          deptCombo.setItems([]);
        }
        if (typeof opts.onChange === "function") opts.onChange();
      }
    });

    var deptCombo = attachCombo({
      inputId: opts.deptInputId,
      hiddenId: opts.deptHiddenId,
      listId: opts.deptListId,
      allLabel: opts.allLabel ? "All Departments" : null,
      onChange: async function (deptId) {
        branchCombo.setValue("", "");
        subCombo.setValue("", "");
        subCombo.setItems([]);
        if (deptId) {
          var branches = await cachedGet(
            "/employees/org/branches/?department=" + deptId + "&active_only=1" + scopeQuery
          );
          branchCombo.setItems(branches);
        } else {
          branchCombo.setItems([]);
        }
        if (typeof opts.onChange === "function") opts.onChange();
      }
    });

    var branchCombo = attachCombo({
      inputId: opts.branchInputId,
      hiddenId: opts.branchHiddenId,
      listId: opts.branchListId,
      allLabel: opts.allLabel ? "All Branches" : null,
      onChange: async function (branchId) {
        subCombo.setValue("", "");
        if (branchId) {
          var subs = await cachedGet(
            "/employees/org/sub-branches/?branch=" + branchId + "&active_only=1" + scopeQuery
          );
          subCombo.setItems(subs);
        } else {
          subCombo.setItems([]);
        }
        if (typeof opts.onChange === "function") opts.onChange();
      }
    });

    var subCombo = attachCombo({
      inputId: opts.subInputId,
      hiddenId: opts.subHiddenId,
      listId: opts.subListId,
      allLabel: opts.allLabel ? "All Sub Branches" : null,
      onChange: function () {
        if (typeof opts.onChange === "function") opts.onChange();
      }
    });

    var dirs = await cachedGet(
      "/employees/org/directorates/?active_only=1" + scopeQuery
    );
    if (dirCombo) dirCombo.setItems(dirs);

    return {
      dir: dirCombo,
      dept: deptCombo,
      branch: branchCombo,
      sub: subCombo,
      setSelection: async function (sel) {
        var reqs = [];
        if (sel.directorate && dirCombo) {
          dirCombo.setValue(sel.directorate, sel.directorateName);
          reqs.push(
            cachedGet("/employees/org/departments/?directorate=" + sel.directorate + "&active_only=1" + scopeQuery)
              .then(function (depts) { if (deptCombo) deptCombo.setItems(depts); })
          );
        }
        if (sel.department && deptCombo) {
          deptCombo.setValue(sel.department, sel.departmentName);
          reqs.push(
            cachedGet("/employees/org/branches/?department=" + sel.department + "&active_only=1" + scopeQuery)
              .then(function (branches) { if (branchCombo) branchCombo.setItems(branches); })
          );
        }
        if (sel.branch && branchCombo) {
          branchCombo.setValue(sel.branch, sel.branchName);
          reqs.push(
            cachedGet("/employees/org/sub-branches/?branch=" + sel.branch + "&active_only=1" + scopeQuery)
              .then(function (subs) { if (subCombo) subCombo.setItems(subs); })
          );
        }
        if (reqs.length) {
          await Promise.all(reqs);
        }
        if (sel.subBranch && subCombo) {
          subCombo.setValue(sel.subBranch, sel.subBranchName);
        }
      },
      getSelection: function () {
        return {
          directorate: dirCombo ? dirCombo.getValue() : "",
          department: deptCombo ? deptCombo.getValue() : "",
          branch: branchCombo ? branchCombo.getValue() : "",
          sub_branch: subCombo ? subCombo.getValue() : ""
        };
      }
    };
  }

  window.NEAOrgCombo = {
    attachCombo: attachCombo,
    createCascade: createCascade
  };
})(window);

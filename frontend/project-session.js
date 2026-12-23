// Keep the active tab recoverable without overwriting another tab's newer project.
(() => {
    "use strict";
    const projectKey = "robanstudio.project.v1";
    const draftKey = "robanstudio.module-draft.v1";

    function open(browser) {
        let local, shared;
        try { local = browser.sessionStorage.getItem(projectKey); } catch { /* Use the shared project. */ }
        try { shared = browser.localStorage.getItem(projectKey); } catch { /* Storage may be disabled. */ }
        let baseline = local ?? shared;
        let current = baseline;
        let sharedSaved = false, tabSaved = false, draftSaved = true, conflict = false;

        function save(project, publish = false) {
            current = JSON.stringify(project);
            tabSaved = sharedSaved = conflict = false;
            try {
                browser.sessionStorage.setItem(projectKey, current);
                tabSaved = true;
            } catch { /* Keep trying the shared copy. */ }
            try {
                const latest = browser.localStorage.getItem(projectKey);
                conflict = !publish && latest !== baseline && latest !== current;
                if (conflict) return;
                if (latest !== current) browser.localStorage.setItem(projectKey, current);
                baseline = current;
                sharedSaved = true;
            } catch { /* The UI reports which copy, if any, was saved. */ }
        }

        function sync(event) {
            if (event.key !== projectKey && event.key !== null) return;
            try {
                if (event.storageArea !== browser.localStorage) return;
                conflict = browser.localStorage.getItem(projectKey) !== current;
                sharedSaved = !conflict;
                if (sharedSaved) baseline = current;
            } catch { sharedSaved = false; }
        }

        function saveDraft(draft) {
            try {
                if (draft) browser.sessionStorage.setItem(draftKey, JSON.stringify(draft));
                else browser.sessionStorage.removeItem(draftKey);
                draftSaved = true;
            } catch { draftSaved = !draft; }
        }

        function readDraft() {
            if (!local) return null;
            try { return JSON.parse(browser.sessionStorage.getItem(draftKey)); }
            catch { return null; }
        }

        return {
            initial: baseline, save, sync, readDraft, saveDraft,
            get conflict() { return conflict; },
            get sharedSaved() { return sharedSaved; },
            get recoverable() { return (sharedSaved || tabSaved) && draftSaved; }
        };
    }

    window.RobanProjectSession = {open};
})();

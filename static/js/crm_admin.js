const crmEditor = document.querySelector("[data-crm-editor]");
if (crmEditor) {
    const snapshot = () => JSON.stringify([...new FormData(crmEditor)]);
    const initial = snapshot();
    const draftStatus = crmEditor.querySelector("[data-crm-draft-status]");

    function warnUnsaved(event) {
        event.preventDefault();
        event.returnValue = true;
    }

    function checkChanges() {
        const changed = snapshot() !== initial;
        draftStatus.textContent = changed ? "Unsaved changes" : "";
        if (changed) window.addEventListener("beforeunload", warnUnsaved);
        else window.removeEventListener("beforeunload", warnUnsaved);
    }

    crmEditor.addEventListener("input", checkChanges);
    crmEditor.addEventListener("change", checkChanges);
    crmEditor.addEventListener("submit", () => window.removeEventListener("beforeunload", warnUnsaved));
}

const links = document.querySelector("[data-lookup-url]");
if (links) {
    const companySearch = links.querySelector("#crm-company-search");
    const jobSearch = links.querySelector("#crm-job-search");
    const company = links.querySelector("#crm-company");
    const job = links.querySelector("#crm-job");
    const companyStatus = links.querySelector("#crm-company-status");
    const jobStatus = links.querySelector("#crm-job-status");
    const base = links.dataset.lookupUrl;

    function configureLookup(input, select, status, getUrl, emptyLabel) {
        let timer;
        let revision = 0;

        async function load() {
            const current = ++revision;
            try {
                const url = getUrl();
                if (!url) return;
                status.textContent = "Searching…";
                const reply = await fetch(`${url}?q=${encodeURIComponent(input.value.trim())}`);
                if (!reply.ok) throw new Error();
                const items = await reply.json();
                if (current !== revision) return;
                const selected = select.selectedOptions[0];
                const value = select.value;
                select.replaceChildren(new Option(emptyLabel, ""));
                if (value && !items.some(item => String(item.id) === value)) select.add(selected);
                for (const item of items) select.add(new Option(item.name, item.id));
                select.value = value;
                if (!items.length) status.textContent = "No matches. Try another search.";
                else if (input.value.trim()) status.textContent = `${items.length} matches shown. Select one from the list.`;
                else status.textContent = "";
            } catch {
                if (current === revision) status.textContent = "Search is unavailable. Try again.";
            }
        }

        input.addEventListener("input", () => {
            clearTimeout(timer);
            revision++;
            timer = setTimeout(load, 200);
        });
        return load;
    }

    const loadCompanies = configureLookup(companySearch, company, companyStatus, () => base, "No linked company");
    const loadJobs = configureLookup(jobSearch, job, jobStatus, () => company.value && `${base}/${company.value}/jobs`, "No linked job");

    company.addEventListener("change", () => {
        jobSearch.value = "";
        job.replaceChildren(new Option("No linked job", ""));
        jobSearch.disabled = job.disabled = !company.value;
        jobStatus.textContent = "";
        loadJobs();
    });

    loadCompanies();
    if (company.value) loadJobs();
}

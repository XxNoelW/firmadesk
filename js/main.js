/* FirmaDesk signed-in app. Hash routes, no build step. */
(function () {
  var state = {
    user: null,
    companies: [],
    company: null,
    home: null,
    members: [],
    joinCode: null,
    route: { name: "signin" },
    flash: "",
    flashKind: "info",
    preview: null,
    signupLang: "en",
    pending: null,
    routeKey: "",
    analytics: null,
    ledger: null,
    moneyRange: "this_month",
    moneyType: "",
    moneyCategory: "",
    moneyOffset: 0,
    moneyFrom: "",
    moneyTo: "",
    editingTx: null,
    tasks: null,
    taskFilter: "all",
    editingTask: null,
    doneOpen: false,
    advisor: null,
    aiMessages: [],
    aiEntry: null,
    rolesInfo: null,
    rolesTarget: null,
    openRole: null,
    chatKey: "general",
    chatPicked: false,
    chatMessages: [],
    chatOverview: [],
    aiEntryText: "",
    aiEntryBusy: false,
    aiEntryError: "",
  };
  var navGen = 0;

  function t(key, vars) {
    return FirmaDeskI18n.t(key, vars);
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function icon(id, extra) {
    return '<svg class="icon' + (extra ? " " + extra : "") + '" aria-hidden="true"><use href="#' + id + '"/></svg>';
  }

  function logo(href, extra) {
    return (
      '<a class="logo' + (extra ? " " + extra : "") + '" href="' + href + '" aria-label="FirmaDesk"><span class="logo-mark"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"><path d="M7 5.5v13"/><path d="M7 6h10"/><path d="M7 12h7"/></svg></span>FirmaDesk</a>'
    );
  }

  function errText(err) {
    var code = err && err.code ? err.code : "internal_error";
    if (code === "not_found") return t("access");
    if (FirmaDeskI18n.has("err." + code)) return t("err." + code);
    return t("err.internal_error");
  }

  function initials(name) {
    var parts = String(name || "").trim().split(/\s+/).slice(0, 2);
    return parts
      .map(function (part) {
        return part.charAt(0).toUpperCase();
      })
      .join("");
  }

  function avatarClass(id) {
    var n = 0;
    var s = String(id || "");
    for (var i = 0; i < s.length; i++) n = (n + s.charCodeAt(i)) % 6;
    return "av" + (n + 1);
  }

  function formatWhen(ms) {
    try {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: "Europe/Budapest",
        year: "numeric",
        month: "short",
        day: "numeric",
      }).format(new Date(ms));
    } catch (err) {
      return "";
    }
  }

  function memberLabel(n) {
    if (FirmaDeskI18n.lang() === "en") return n === 1 ? "1 member" : n + " members";
    return n + " tag";
  }

  function roleBadge(role) {
    return '<span class="badge badge-' + esc(role) + '">' + esc(t("role." + role)) + "</span>";
  }

  function langToggle() {
    return "";
  }

  function queueFlash(message) {
    try {
      sessionStorage.setItem("firmadesk.flash", message);
    } catch (err) {
      state.flash = message;
      state.flashKind = "info";
    }
  }

  function flashHtml() {
    if (!state.flash) return "";
    var kind = state.flashKind === "error" ? " error" : " info";
    return '<div class="notice' + kind + '" role="alert">' + icon("i-info") + "<span>" + esc(state.flash) + "</span></div>";
  }

  function mark(name) {
    var ch = String(name || "?").trim().charAt(0).toUpperCase();
    return ch || "?";
  }

  function currentCompanyId() {
    if (state.route && state.route.id && state.company && state.company.id === state.route.id) return state.route.id;
    try {
      var saved = localStorage.getItem("firmadesk.currentCompany.v1");
      if (saved && state.companies.some(function (company) { return company.id === saved; })) return saved;
    } catch (err) {
      /* ignore */
    }
    return "";
  }

  function currentCompany() {
    var id = currentCompanyId();
    if (state.company && state.company.id === id) return state.company;
    return state.companies.find(function (company) { return company.id === id; }) || null;
  }

  function parseRoute() {
    var raw = (location.hash || "").replace(/^#/, "");
    if (!raw || raw === "/") return { name: state.user ? "home" : "signin" };
    var parts = raw.split("/").filter(Boolean).map(decodeURIComponent);
    var head = parts[0];
    if (["signin", "signup", "home", "join", "settings", "privacy", "terms"].indexOf(head) !== -1) return { name: head };
    if (head === "companies" && parts[1] === "new") return { name: "create" };
    if (head === "companies" && parts[1]) {
      var sub = parts[2] || "";
      if (sub === "people") return { name: "people", id: parts[1] };
      if (sub === "money") return { name: "money", id: parts[1] };
      if (sub === "tasks") return { name: "tasks", id: parts[1] };
      if (sub === "chat") return { name: "chat", id: parts[1] };
      if (sub === "messages") return { name: "messages", id: parts[1], convo: parts[3] || "" };
      if (sub === "roles") return { name: "roles", id: parts[1] };
      if (!sub) return { name: "company", id: parts[1] };
    }
    return { name: state.user ? "home" : "signin" };
  }

  function isPublic(name) {
    return name === "signin" || name === "signup" || name === "privacy" || name === "terms";
  }

  async function navigate() {
    var gen = ++navGen;
    var route = parseRoute();
    if ((route.name === "signin" || route.name === "signup") && state.user) {
      location.hash = "#/home";
      return;
    }
    if (!state.user && !isPublic(route.name)) {
      location.hash = "#/signin";
      return;
    }
    if (route.name === "soon") {
      try {
        sessionStorage.setItem("firmadesk.flash", t("soon"));
      } catch (err) {
        state.flash = t("soon");
      }
      location.hash = "#/companies/" + encodeURIComponent(route.id);
      return;
    }
    state.flash = "";
    state.flashKind = "info";
    try {
      var stored = sessionStorage.getItem("firmadesk.flash");
      if (stored) {
        sessionStorage.removeItem("firmadesk.flash");
        state.flash = stored;
        state.flashKind = "info";
      }
    } catch (err) {
      /* ignore */
    }
    state.route = route;
    if (state.user && !isPublic(route.name)) {
      try {
        var list = await FirmaDeskApi.get("/api/companies");
        if (gen !== navGen) return;
        state.companies = list.companies || [];
      } catch (err) {
        if (err.status === 401) return signedOut();
        state.flash = errText(err);
        state.flashKind = "error";
      }
    }
    if (route.id) {
      try {
        var detail = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(route.id));
        if (gen !== navGen) return;
        state.company = detail.company;
        state.home = detail.home || {};
        localStorage.setItem("firmadesk.currentCompany.v1", route.id);
        if (route.name === "money" && !can("view_money")) {
          try {
            sessionStorage.setItem("firmadesk.flash", t("workerMoney"));
          } catch (err) {
            state.flash = t("workerMoney");
          }
          location.hash = "#/companies/" + encodeURIComponent(route.id);
          return;
        }
      } catch (err) {
        if (gen !== navGen) return;
        if (err.status === 401) return signedOut();
        state.company = null;
        state.home = null;
        state.flash = t("access");
        state.flashKind = "error";
        if (location.hash !== "#/home") location.hash = "#/home";
        return;
      }
      if (route.name === "people") {
        try {
          var members = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(route.id) + "/members");
          if (gen !== navGen) return;
          state.members = members.members || [];
          state.joinCode = null;
          await loadRoles(route.id);
          state.apiKeys = null;
          state.newApiKey = null;
          try {
            state.apiKeys = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(route.id) + "/api-keys");
          } catch (keyErr) {
            state.apiKeys = null; // the card just stays hidden
          }
          if (can("invite_people")) {
            state.joinCode = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(route.id) + "/join-code");
          }
        } catch (err) {
          if (err.status === 401) return signedOut();
          state.flash = errText(err);
          state.flashKind = "error";
        }
      }
      if (route.name === "money") {
        try {
          await loadMoney(route.id);
          if (gen !== navGen) return;
        } catch (err) {
          if (err.status === 401) return signedOut();
          state.flash = errText(err);
          state.flashKind = "error";
        }
      }
      if (route.name === "tasks") {
        try {
          await loadTasks(route.id);
          if (gen !== navGen) return;
        } catch (err) {
          if (err.status === 401) return signedOut();
          state.flash = errText(err);
          state.flashKind = "error";
        }
      }
      if (route.name === "messages") {
        try {
          await loadTeamChat(route.id, route.convo);
          if (gen !== navGen) return;
        } catch (err) {
          if (err.status === 401) return signedOut();
          state.flash = errText(err);
          state.flashKind = "error";
        }
      }
      if (route.name === "roles") {
        try {
          var roleMembers = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(route.id) + "/members");
          state.members = roleMembers.members || [];
          await loadRoles(route.id);
          if (gen !== navGen) return;
        } catch (err) {
          if (err.status === 401) return signedOut();
          state.flash = errText(err);
          state.flashKind = "error";
        }
      }
      if (route.name === "chat") {
        try {
          await loadAdvisor(route.id);
          if (gen !== navGen) return;
        } catch (err) {
          if (err.status === 401) return signedOut();
          state.flash = errText(err);
          state.flashKind = "error";
        }
      }
    } else {
      state.company = null;
      state.home = null;
      state.members = [];
      state.joinCode = null;
    }
    if (gen !== navGen) return;
    render();
  }

  async function loadMoney(id) {
    var analyticsQuery = new URLSearchParams();
    analyticsQuery.set("range", state.moneyRange);
    if (state.moneyRange === "custom" && state.moneyFrom && state.moneyTo) {
      analyticsQuery.set("from", state.moneyFrom);
      analyticsQuery.set("to", state.moneyTo);
    }
    state.analytics = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(id) + "/analytics?" + analyticsQuery.toString());
    var ledgerQuery = new URLSearchParams();
    if (state.analytics.from) ledgerQuery.set("from", state.analytics.from);
    if (state.analytics.to) ledgerQuery.set("to", state.analytics.to);
    if (state.moneyType) ledgerQuery.set("type", state.moneyType);
    if (state.moneyCategory) ledgerQuery.set("category", state.moneyCategory);
    ledgerQuery.set("limit", "50");
    ledgerQuery.set("offset", String(state.moneyOffset || 0));
    state.ledger = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(id) + "/transactions?" + ledgerQuery.toString());
  }

  async function loadTasks(id) {
    var listed = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(id) + "/tasks");
    state.tasks = listed.tasks || [];
    var members = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(id) + "/members");
    state.members = members.members || [];
  }

  async function loadAdvisor(id) {
    state.advisor = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(id) + "/ai");
    if (state.advisor && state.advisor.enabled) {
      var thread = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(id) + "/ai/messages");
      state.aiMessages = thread.messages || [];
    } else {
      state.aiMessages = [];
    }
  }

  function signedOut() {
    FirmaDeskAuth.clear();
    state.user = null;
    state.companies = [];
    if (location.hash !== "#/signin") location.hash = "#/signin";
    else render();
  }

  function render() {
    var skip = document.getElementById("skip");
    if (skip) skip.textContent = t("skip");
    document.documentElement.lang = FirmaDeskI18n.lang();
    var route = state.route;
    var titles = {
      money: "app.moneyTitle",
      tasks: "app.tasksTitle",
      chat: "app.chatTitle",
      messages: "app.messagesTitle",
      roles: "app.rolesTitle",
      signin: "app.signinTitle",
      signup: "app.signupTitle",
      home: "app.homeTitle",
      company: "app.companyTitle",
      people: "app.peopleTitle",
      settings: "app.settingsTitle",
      join: "app.joinTitle",
      create: "app.createTitle",
      privacy: "privacy.title",
      terms: "terms.title",
    };
    document.title = t(titles[route.name] || "app.homeTitle");
    var html = "";
    if (route.name === "signin" || route.name === "signup") html = renderAuth(route.name);
    else if (route.name === "privacy" || route.name === "terms") html = renderLegal(route.name);
    else html = renderShell(route);
    document.getElementById("root").innerHTML = html;
    if (route.name === "messages") {
      if (!chatTimer) startChatPolling();
      var log = document.getElementById("chat-log");
      if (log) log.scrollTop = log.scrollHeight;
    } else {
      stopChatPolling();
    }
    var key = route.name + ":" + (route.id || "") + ":" + (route.convo || "");
    if (key !== state.routeKey) {
      state.routeKey = key;
      var heading = document.querySelector("#main h1");
      if (heading) {
        heading.setAttribute("tabindex", "-1");
        heading.focus();
      }
    }
  }

  function renderAuth(which) {
    var signup = which === "signup";
    var lang = state.signupLang || FirmaDeskI18n.lang();
    // One EDUW Account for every EDUW site: no separate FirmaDesk password.
    var fields =
      '<button class="btn btn-primary btn-lg btn-block" type="button" data-action="eduw">' + esc(t("eduw.continue")) + "</button>" +
      '<p class="hint" style="text-align:center">' + esc(t("eduw.hint")) + "</p>" +
      (signup ? '<p class="hint" style="text-align:center">' + esc(t("termsNote")) + " " +
        '<a href="index.html#privacy">' + esc(t("privacy")) + "</a> · <a href=\"index.html#terms\">" + esc(t("terms")) + "</a></p>" : "");
    return (
      '<div class="auth"><aside class="auth-art" aria-hidden="true"><div class="grid"></div>' +
      logo("index.html") +
      '<div style="position:relative;z-index:1"><blockquote>' + esc(t("quote")).replace(esc(t("quoteEm")), "<em>" + esc(t("quoteEm")) + "</em>") + '</blockquote><div class="chipcode">7K2M-Q9PL</div></div>' +
      "<small>" + esc(t("quoteNote")) + "</small></aside>" +
      '<div class="auth-main"><div class="auth-top">' + logo("index.html", "m") + langToggle() + "</div>" +
      '<main class="auth-card" id="main"><h1 class="display">' + esc(signup ? t("signupTitle") : t("signinTitle")) + "</h1>" +
      '<p class="sub">' + esc(signup ? t("signupLead") : t("signinLead")) + "</p>" +
      flashHtml() + '<div id="form-error" class="notice error" role="alert" hidden></div>' +
      '<form data-form="' + which + '" novalidate>' + fields + "</form>" +
      '<p class="alt">' + (signup
        ? esc(t("haveAccount")) + ' <a href="#/signin">' + esc(t("login")) + "</a>"
        : esc(t("noAccount")) + ' <a href="#/signup">' + esc(t("signup")) + "</a>") +
      "</p></main></div></div>"
    );
  }

  function renderLegal(which) {
    var prefix = which === "privacy" ? "privacy" : "terms";
    return (
      '<main class="legal" id="main"><div class="legal-top">' + logo("index.html") + langToggle() + "</div>" +
      "<h1>" + esc(t(prefix + ".title")) + "</h1><p>" + esc(t(prefix + ".lead")) + "</p>" +
      "<p>" + esc(t(prefix + ".p1")) + "</p><p>" + esc(t(prefix + ".p2")) + "</p><p>" + esc(t(prefix + ".p3")) + "</p>" +
      (which === "privacy" ? "<p>" + esc(t("privacy.p4")) + "</p>" : "") +
      '<p><a href="index.html">' + esc(t("backHome")) + "</a></p></main>"
    );
  }

  function renderShell(route) {
    var company = currentCompany();
    var canMoney = company && can("view_money", company);
    var active = route.name === "people" ? "people" : route.name === "money" ? "money" : route.name === "tasks" ? "tasks" : route.name === "messages" ? "messages" : route.name === "settings" || route.name === "chat" || route.name === "roles" ? "more" : "home";
    var messagesHref = company ? "#/companies/" + encodeURIComponent(company.id) + "/messages" : "";
    var rolesHref = company ? "#/companies/" + encodeURIComponent(company.id) + "/roles" : "";
    var homeHref = company ? "#/companies/" + encodeURIComponent(company.id) : "#/home";
    var peopleHref = company ? "#/companies/" + encodeURIComponent(company.id) + "/people" : "#/home";
    var moneyHref = canMoney ? "#/companies/" + encodeURIComponent(company.id) + "/money" : "";
    var tasksHref = company ? "#/companies/" + encodeURIComponent(company.id) + "/tasks" : "";
    var chatHref = company ? "#/companies/" + encodeURIComponent(company.id) + "/chat" : "";
    var openCount = route.name === "tasks" && state.tasks ? state.tasks.filter(function (task) { return task.status !== "done"; }).length : 0;
    var taskPill = openCount ? '<span class="pill">' + esc(String(openCount)) + "</span>" : "";
    var tasksNav = company
      ? '<a href="' + tasksHref + '"' + (route.name === "tasks" ? ' aria-current="page"' : "") + ">" + icon("i-tasks") + "<span>" + esc(t("tasks")) + "</span>" + taskPill + "</a>"
      : "";
    var switchName = company ? company.name : t("noCompany");
    var switchMeta = company ? t("role." + company.role) + " · " + memberLabel(company.member_count) : t("pickCompany");
    var main = flashHtml();
    if (route.name === "home") main += renderCompanyList();
    else if (route.name === "create") main += renderCreate();
    else if (route.name === "join") main += renderJoin();
    else if (route.name === "company") main += renderCompanyHome();
      else if (route.name === "money") main += renderMoney();
      else if (route.name === "tasks") main += renderTasks();
      else if (route.name === "chat") main += renderChat();
      else if (route.name === "messages") main += renderTeamChat();
      else if (route.name === "roles") main += renderRoles();
      else if (route.name === "people") main += renderPeople();
    else if (route.name === "settings") main += renderSettings();
    return (
      '<div class="app"><aside class="sidebar" aria-label="' + esc(t("nav.main")) + '">' +
      logo("index.html") +
      '<button class="side-switch" type="button" data-action="switcher" aria-label="' + esc(t("switcher") + ": " + switchName) + '">' +
      '<span class="co-mark" aria-hidden="true">' + esc(mark(company ? company.name : "?")) + "</span>" +
      '<span class="t"><span class="n">' + esc(switchName) + '</span><span class="r">' + esc(switchMeta) + "</span></span>" +
      icon("i-updown", "icon-sm faint") + "</button>" +
      '<nav class="nav" aria-label="' + esc(t("nav.company")) + '">' +
      '<a href="' + homeHref + '"' + (route.name === "company" ? ' aria-current="page"' : "") + ">" + icon("i-home") + "<span>" + esc(t("home")) + "</span></a>" +
      (canMoney ? '<a href="' + moneyHref + '"' + (route.name === "money" ? ' aria-current="page"' : "") + ">" + icon("i-wallet") + "<span>" + esc(t("money")) + "</span></a>" : "") +
      tasksNav +
      (company ? '<a href="' + peopleHref + '"' + (route.name === "people" ? ' aria-current="page"' : "") + ">" + icon("i-users") + "<span>" + esc(t("people")) + "</span></a>" : "") +
      (company ? '<a href="' + messagesHref + '"' + (route.name === "messages" ? ' aria-current="page"' : "") + ">" + icon("i-message") + "<span>" + esc(t("chat")) + "</span></a>" : "") +
      (company ? '<a href="' + rolesHref + '"' + (route.name === "roles" ? ' aria-current="page"' : "") + ">" + icon("i-shield") + "<span>" + esc(t("roles")) + "</span></a>" : "") +
      (company ? '<a href="' + chatHref + '"' + (route.name === "chat" ? ' aria-current="page"' : "") + ">" + icon("i-sparkles") + "<span>" + esc(t("advisor")) + '</span><span class="new">AI</span></a>' : "") +
      "</nav>" +
      '<nav class="nav" aria-label="' + esc(t("nav.companies")) + '">' +
      '<a href="#/home"' + (route.name === "home" ? ' aria-current="page"' : "") + ">" + icon("i-home") + "<span>" + esc(t("allCompanies")) + "</span></a>" +
      '<a href="#/companies/new"' + (route.name === "create" ? ' aria-current="page"' : "") + ">" + icon("i-plus") + "<span>" + esc(t("newCompany")) + "</span></a>" +
      '<a href="#/join"' + (route.name === "join" ? ' aria-current="page"' : "") + ">" + icon("i-key") + "<span>" + esc(t("joinNav")) + "</span></a>" +
      "</nav>" +
      '<div class="side-foot">' + langToggle() +
      '<div class="who"><span class="avatar ' + avatarClass(state.user.id) + '" aria-hidden="true">' + esc(initials(state.user.display_name)) + "</span><div><div class=\"n\">" + esc(state.user.display_name) + '</div><div class="e">' + esc(state.user.email) + "</div></div></div>" +
      '<button class="btn btn-ghost btn-sm" type="button" data-action="logout" style="justify-content:flex-start">' + icon("i-logout", "icon-sm") + " " + esc(t("logout")) + "</button>" +
      "</div></aside>" +
      '<div class="col-main" style="min-width:0"><header class="topbar">' +
      '<button class="co" type="button" data-action="switcher" aria-label="' + esc(t("switcher") + ": " + switchName) + '"><span class="co-mark" aria-hidden="true">' + esc(mark(company ? company.name : "?")) + '</span><span class="co-name">' + esc(switchName) + "</span>" + icon("i-updown", "icon-sm faint") + "</button>" +
      langToggle() + "</header>" +
      '<main class="main" id="main">' + main + "</main></div></div>" +
      '<nav class="bottombar" aria-label="' + esc(t("nav.main")) + '">' +
      '<a href="' + (company && (route.name === "company" || route.name === "people" || route.name === "money" || route.name === "tasks" || route.name === "chat" || route.name === "messages" || route.name === "roles") ? homeHref : "#/home") + '"' + (active === "home" ? ' aria-current="page"' : "") + ">" + icon("i-home") + "<span>" + esc(t("home")) + "</span></a>" +
      (canMoney ? '<a href="' + moneyHref + '"' + (route.name === "money" ? ' aria-current="page"' : "") + ">" + icon("i-wallet") + "<span>" + esc(t("money")) + "</span></a>" : "") +
      (company ? '<a href="' + tasksHref + '"' + (route.name === "tasks" ? ' aria-current="page"' : "") + ">" + icon("i-tasks") + "<span>" + esc(t("tasks")) + "</span></a>" : "") +
      (company ? '<a href="' + messagesHref + '"' + (route.name === "messages" ? ' aria-current="page"' : "") + ">" + icon("i-message") + "<span>" + esc(t("chat")) + "</span></a>" : "") +
      (canMoney || company ? "" : '<a href="' + peopleHref + '"' + (route.name === "people" ? ' aria-current="page"' : "") + ">" + icon("i-users") + "<span>" + esc(t("people")) + "</span></a>") +
      '<button type="button" data-action="more"' + (active === "more" ? ' aria-current="page"' : "") + ">" + icon("i-more") + "<span>" + esc(t("more")) + "</span></button></nav>" +
      renderSwitcher(company) + renderMore(company)
    );
  }

  function renderSwitcher(company) {
    var items = state.companies
      .map(function (item) {
        return (
          '<a class="company-card card" href="#/companies/' + encodeURIComponent(item.id) + '"><span class="co-mark">' + esc(mark(item.name)) + "</span><span class=\"t\"><span class=\"n\">" + esc(item.name) + '</span><span class="meta">' + roleBadge(item.role) + "<span>" + esc(memberLabel(item.member_count)) + "</span></span></span></a>"
        );
      })
      .join("");
    return (
      '<dialog class="modal" id="switch-modal" aria-labelledby="switch-title"><div class="modal-head"><h2 id="switch-title">' + esc(t("switcher")) + '</h2><button class="btn btn-ghost icon-btn" type="button" data-action="close" aria-label="' + esc(t("cancel")) + '">' + icon("i-x") + "</button></div>" +
      '<div class="modal-body"><div class="menu-list">' + (items || '<p class="muted">' + esc(t("noMemberships")) + "</p>") +
      '<a class="btn btn-secondary" href="#/home">' + icon("i-home", "icon-sm") + " " + esc(t("allCompanies")) + "</a>" +
      '<a class="btn btn-secondary" href="#/companies/new">' + icon("i-plus", "icon-sm") + " " + esc(t("newCompany")) + "</a>" +
      '<a class="btn btn-secondary" href="#/join">' + icon("i-key", "icon-sm") + " " + esc(t("joinNav")) + "</a></div></div></dialog>"
    );
  }

  function renderMore(company) {
    var leave = "";
    if (company && state.route.id === company.id) {
      leave = '<button class="btn btn-secondary" type="button" data-action="leave">' + esc(t("leave")) + "</button>";
    }
    return (
      '<dialog class="modal" id="more-modal" aria-labelledby="more-title"><div class="modal-head"><h2 id="more-title">' + esc(t("menuTitle")) + '</h2><button class="btn btn-ghost icon-btn" type="button" data-action="close" aria-label="' + esc(t("cancel")) + '">' + icon("i-x") + "</button></div>" +
      '<div class="modal-body menu-list">' +
      (company ? '<a class="btn btn-secondary" href="#/companies/' + encodeURIComponent(company.id) + '/messages">' + icon("i-message", "icon-sm") + " " + esc(t("chat")) + "</a>" : "") +
      (company ? '<a class="btn btn-secondary" href="#/companies/' + encodeURIComponent(company.id) + '/roles">' + icon("i-shield", "icon-sm") + " " + esc(t("roles")) + "</a>" : "") +
      (company ? '<a class="btn btn-secondary" href="#/companies/' + encodeURIComponent(company.id) + '/chat">' + icon("i-sparkles", "icon-sm") + " " + esc(t("advisor")) + "</a>" : "") +
      (company ? '<a class="btn btn-secondary" href="#/companies/' + encodeURIComponent(company.id) + '/people">' + icon("i-users", "icon-sm") + " " + esc(t("people")) + "</a>" : "") +
      '<a class="btn btn-secondary" href="#/settings">' + icon("i-settings", "icon-sm") + " " + esc(t("settings")) + "</a>" +
      '<a class="btn btn-secondary" href="#/home">' + esc(t("allCompanies")) + "</a>" +
      '<a class="btn btn-secondary" href="#/companies/new">' + esc(t("newCompany")) + "</a>" +
      '<a class="btn btn-secondary" href="#/join">' + esc(t("joinNav")) + "</a>" +
      leave +
      '<button class="btn btn-ghost" type="button" data-action="logout">' + icon("i-logout", "icon-sm") + " " + esc(t("logout")) + "</button></div></dialog>" +
      '<dialog class="modal" id="confirm-modal" aria-labelledby="confirm-title"><div class="modal-head"><h2 id="confirm-title"></h2></div><div class="modal-body"><p class="muted" id="confirm-body"></p></div><div class="modal-foot"><button class="btn btn-secondary" type="button" data-action="close">' + esc(t("cancel")) + '</button><button class="btn btn-danger" type="button" id="confirm-yes" data-action="confirm-yes"></button></div></dialog>'
    );
  }

  function renderCompanyList() {
    var owned = state.companies.filter(function (company) { return company.role === "owner"; });
    var joined = state.companies.filter(function (company) { return company.role !== "owner"; });
    if (!state.companies.length) {
      return (
        '<div class="page-head"><div><div class="eyebrow">FirmaDesk</div><h1>' + esc(t("emptyTitle")) + "</h1><p class=\"sub\">" + esc(t("emptyBody")) + "</p></div></div>" +
        '<div class="card empty-card"><a class="btn btn-primary" href="#/companies/new">' + icon("i-plus", "icon-sm") + " " + esc(t("newCompany")) + '</a><a class="btn btn-secondary" href="#/join">' + icon("i-key", "icon-sm") + " " + esc(t("joinNav")) + "</a></div>"
      );
    }
    function cards(list) {
      return (
        '<div class="company-grid">' +
        list
          .map(function (company) {
            return (
              '<a class="card company-card" href="#/companies/' + encodeURIComponent(company.id) + '"><span class="co-mark">' + esc(mark(company.name)) + '</span><span class="t"><span class="n">' + esc(company.name) + '</span><span class="meta">' + roleBadge(company.role) + "<span>" + esc(memberLabel(company.member_count)) + "</span></span></span>" + icon("i-chevron") + "</a>"
            );
          })
          .join("") +
        "</div>"
      );
    }
    return (
      '<div class="page-head"><div><div class="eyebrow">FirmaDesk</div><h1>' + esc(t("listHead")) + '</h1><p class="sub">' + esc(t("listLead")) + "</p></div>" +
      '<div class="page-actions"><a class="btn btn-secondary" href="#/join">' + esc(t("joinNav")) + '</a><a class="btn btn-primary" href="#/companies/new">' + icon("i-plus", "icon-sm") + " " + esc(t("createSubmit")) + "</a></div></div>" +
      '<div class="stack-lg">' +
      (owned.length ? "<section><h2 class=\"card-title\" style=\"margin-bottom:12px\">" + esc(t("owned")) + "</h2>" + cards(owned) + "</section>" : "") +
      (joined.length ? "<section><h2 class=\"card-title\" style=\"margin-bottom:12px\">" + esc(t("joined")) + "</h2>" + cards(joined) + "</section>" : "") +
      "</div>"
    );
  }

  function renderCreate() {
    return (
      '<div class="page-head"><div><div class="eyebrow">FirmaDesk</div><h1>' + esc(t("createTitle")) + '</h1><p class="sub">' + esc(t("createLead")) + "</p></div></div>" +
      '<form class="card card-pad" data-form="create" style="display:grid;gap:16px;max-width:480px" novalidate>' +
      '<div id="form-error" class="notice error" role="alert" hidden></div>' +
      '<div class="field"><label for="company-name">' + esc(t("companyName")) + '</label><input class="input" id="company-name" name="name" required minlength="2" maxlength="80" autocomplete="organization"></div>' +
      '<button class="btn btn-primary" type="submit">' + esc(t("createSubmit")) + "</button></form>"
    );
  }

  function renderJoin() {
    var preview = state.preview
      ? '<section class="card card-pad" aria-live="polite"><h2 class="card-title">' + esc(state.preview.company_name) + "</h2>" +
        '<p class="muted" style="margin-top:8px">' + esc(t("previewOwner")) + ": " + esc(state.preview.owner_display_name) + "</p>" +
        '<p class="muted">' + esc(t("previewMembers")) + ": " + esc(memberLabel(state.preview.member_count)) + "</p>" +
        '<button class="btn btn-primary" type="button" data-action="confirm-join" style="margin-top:16px">' + esc(t("joinConfirm")) + "</button></section>"
      : "";
    return (
      '<div class="page-head"><div><div class="eyebrow">FirmaDesk</div><h1>' + esc(t("joinTitlePage")) + '</h1><p class="sub">' + esc(t("joinLead")) + "</p></div></div>" +
      '<div class="stack" style="max-width:480px"><form class="card card-pad" data-form="preview" style="display:grid;gap:16px" novalidate>' +
      '<div id="form-error" class="notice error" role="alert" hidden></div>' +
      '<div class="field"><label for="join-code">' + esc(t("code")) + '</label><input class="input" id="join-code" name="code" required autocomplete="off" autocapitalize="characters" placeholder="' + esc(t("codePh")) + '" value="' + esc(state.preview ? state.preview.code : "") + '"></div>' +
      '<button class="btn btn-secondary" type="submit">' + esc(t("preview")) + "</button></form>" + preview + "</div>"
    );
  }

  function huf(amount, signed) {
    var text = FirmaDeskMoney.formatAmount(amount);
    if (signed && amount > 0) return "+" + text;
    return text;
  }

  function personName(person) {
    if (!person) return "";
    return person.display_name || t("former");
  }

  function monthShort(ym) {
    var bits = ym.split("-");
    var date = new Date(Date.UTC(Number(bits[0]), Number(bits[1]) - 1, 1));
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      timeZone: "UTC",
    }).format(date);
  }

  function renderCompanyHome() {
    var company = state.company;
    var code = state.home && state.home.join_code ? state.home.join_code.code : "";
    var card = code
      ? joinCard(code, { title: t("joinTitle"), help: t("joinHelp"), copyLabel: t("copy"), rotate: false })
      : "";
    var money = state.home && state.home.money;
    var figures = "";
    if (money && can("view_money")) {
      var netClass = money.this_month_net < 0 ? " neg" : "";
      figures =
        '<div class="stats"><div class="card stat hero"><div class="k">' + icon("i-trend", "icon-sm") + esc(t("net")) + '</div><div class="v num' + netClass + '">' + esc(huf(money.this_month_net, true)) + '</div><div class="d">' + esc(t("range.this_month")) + '</div></div>' +
        '<div class="card stat"><div class="k">' + icon("i-coins", "icon-sm") + esc(t("cash")) + '</div><div class="v num">' + esc(huf(money.cash_position, true)) + '</div><div class="d">' + esc(t("cashHint")) + "</div></div>" +
        '<div class="card stat"><div class="k">' + icon("i-users", "icon-sm") + esc(t("memberStat")) + '</div><div class="v num">' + esc(String(company.member_count)) + "</div></div></div>";
    } else {
      figures = '<div class="stats"><div class="card stat"><div class="k">' + icon("i-users", "icon-sm") + esc(t("memberStat")) + '</div><div class="v num">' + esc(String(company.member_count)) + '</div><div class="d">' + esc(memberLabel(company.member_count)) + "</div></div></div>";
    }
    var note = !can("view_money")
      ? '<div class="notice info" role="note">' + icon("i-info") + "<span>" + esc(t("workerMoney")) + "</span></div>"
      : "";
    var moneyLink = !can("view_money")
      ? ""
      : '<a class="btn btn-primary" href="#/companies/' + encodeURIComponent(company.id) + '/money">' + icon("i-wallet", "icon-sm") + " " + esc(t("openMoney")) + "</a>";
    return (
      '<div class="page-head"><div><div class="eyebrow">' + esc(t("home")) + "</div><h1>" + esc(t("welcome", { name: state.user.display_name })) + '</h1><p class="sub">' + esc(company.name) + " · " + roleBadge(company.role) + "</p></div>" +
      '<div class="page-actions">' + moneyLink + '<a class="btn btn-secondary" href="#/companies/' + encodeURIComponent(company.id) + '/people">' + icon("i-users", "icon-sm") + " " + esc(t("peopleLink")) + "</a></div></div>" +
      '<div class="stack-lg">' + figures + note + card + openTasksBlock() + "</div>"
    );
  }

  function openTasksBlock() {
    var company = state.company;
    var block = state.home && state.home.my_open_tasks;
    var items = (block && block.items) || [];
    var href = "#/companies/" + encodeURIComponent(company.id) + "/tasks";
    var rows = items
      .map(function (task) {
        return taskCard(task, false);
      })
      .join("");
    var empty = items.length ? "" : '<p class="muted">' + esc(t("emptyOpenTasks")) + "</p>";
    return (
      '<section class="card card-pad" aria-labelledby="h-open"><div class="card-head"><h2 class="card-title" id="h-open">' + esc(t("openTasks")) + '</h2><a class="btn btn-ghost btn-sm" href="' + href + '">' + esc(t("openTasksMore")) + "</a></div>" +
      (rows ? '<div class="stack">' + rows + "</div>" : empty) +
      "</section>"
    );
  }

  function canManageTasks() {
    return !!state.company && can("manage_tasks");
  }

  function canChangeTask(task) {
    if (!state.company || !state.user) return false;
    if (can("manage_tasks")) return true;
    return !!(task.assignee && task.assignee.user_id === state.user.id);
  }

  function isOverdue(task) {
    if (!task.due_date || task.status === "done") return false;
    return task.due_date < FirmaDeskDates.budapestParts(new Date()).iso;
  }

  function dueLabel(task) {
    if (!task.due_date) return "";
    var bits = task.due_date.split("-");
    var text = FirmaDeskI18n.lang() === "en"
      ? Number(bits[1]) + "/" + Number(bits[2])
      : Number(bits[1]) + ". " + Number(bits[2]) + ".";
    if (isOverdue(task)) text += " · " + t("overdue");
    return text;
  }

  function assigneeHtml(task) {
    if (!task.assignee) return '<span class="assignee none">' + esc(t("unassigned")) + "</span>";
    var name = personName(task.assignee);
    return '<span class="assignee"><span class="avatar sm ' + avatarClass(task.assignee.user_id) + '" aria-hidden="true">' + esc(initials(name)) + "</span><span>" + esc(name) + "</span></span>";
  }

  function taskCard(task, withStatus) {
    var mine = task.assignee && state.user && task.assignee.user_id === state.user.id ? " mine" : "";
    var done = task.status === "done" ? " done" : "";
    var change = canChangeTask(task);
    var due = task.due_date
      ? '<span class="due' + (isOverdue(task) ? " overdue" : "") + '">' + icon("i-calendar", "icon-sm") + esc(dueLabel(task)) + "</span>"
      : "";
    var desc = task.description ? '<p class="desc">' + esc(task.description) + "</p>" : "";
    var statuses = ["todo", "in_progress", "done"]
      .map(function (status) {
        return '<button type="button" data-action="task-status" data-id="' + esc(task.id) + '" data-status="' + status + '" aria-pressed="' + (task.status === status) + '">' + esc(t("status." + status)) + "</button>";
      })
      .join("");
    var controls = withStatus && change
      ? '<div class="status-ctl" role="group" aria-label="' + esc(t("status.group")) + '">' + statuses + "</div>"
      : "";
    var edit = withStatus && canManageTasks()
      ? '<button class="btn btn-ghost icon-btn sm" type="button" data-action="edit-task" data-id="' + esc(task.id) + '" aria-label="' + esc(t("editTask")) + '">' + icon("i-pencil", "icon-sm") + "</button>"
      : "";
    return (
      '<article class="task' + mine + done + (change ? "" : " readonly") + '" data-id="' + esc(task.id) + '" data-status="' + esc(task.status) + '"' + (change && withStatus ? ' draggable="true"' : "") + ">" +
      '<div class="row" style="align-items:flex-start"><h3 class="t">' + esc(task.title) + "</h3>" + edit + "</div>" +
      desc +
      '<div class="meta">' + assigneeHtml(task) + due + "</div>" +
      controls + "</article>"
    );
  }

  function renderTasks() {
    var company = state.company;
    var tasks = state.tasks || [];
    var open = tasks.filter(function (task) { return task.status !== "done"; }).length;
    var done = tasks.length - open;
    var late = tasks.filter(isOverdue).length;
    var add = canManageTasks()
      ? '<button class="btn btn-primary" type="button" data-action="open-task">' + icon("i-plus", "icon-sm") + " " + esc(t("addTask")) + "</button>"
      : "";
    if (!tasks.length) {
      return (
        '<div class="page-head"><div><div class="eyebrow">' + esc(t("tasks")) + "</div><h1>" + esc(t("tasksTitle")) + '</h1><p class="sub">' + esc(t("tasksLead", { open: 0, done: 0, late: 0 })) + "</p></div>" +
        '<div class="page-actions">' + add + "</div></div>" +
        '<div class="card empty-card"><h2 class="card-title">' + esc(t("emptyTasks")) + '</h2><p class="muted">' + esc(t("emptyTasksBody")) + "</p>" + add + "</div>" +
        taskModal()
      );
    }
    var filters = ["all", "mine", "todo", "done"]
      .map(function (filter) {
        var n = tasks.filter(function (task) { return taskMatches(task, filter); }).length;
        return '<button type="button" data-action="task-filter" data-filter="' + filter + '" aria-pressed="' + (state.taskFilter === filter) + '">' + esc(t("filter." + filter)) + ' <span class="count">' + n + "</span></button>";
      })
      .join("");
    var lanes = ["todo", "in_progress", "done"]
      .map(function (status) {
        var laneTasks = tasks.filter(function (task) { return task.status === status; });
        var hidden = status === "done" && laneTasks.length > 5 && !state.doneOpen;
        var shown = hidden ? laneTasks.slice(0, 5) : laneTasks;
        var cards = shown.map(function (task) { return taskCard(task, true); }).join("");
        var more = hidden
          ? '<button class="collapse" type="button" data-action="show-done">' + esc(t("showDone")) + ' <span class="badge badge-todo plain">+' + (laneTasks.length - shown.length) + "</span></button>"
          : "";
        return '<section class="lane" aria-label="' + esc(t("status." + status)) + '" data-drop="' + status + '"><div class="lane-head"><span class="dot" style="--d:' + (status === "done" ? "var(--fd-accent)" : status === "in_progress" ? "var(--fd-warn)" : "var(--fd-ink-3)") + '"></span>' + esc(t("status." + status)) + '<span class="count">' + laneTasks.length + "</span></div>" + cards + more + "</section>";
      })
      .join("");
    var mobileTasks = tasks.filter(function (task) { return taskMatches(task, state.taskFilter); });
    var mobile = mobileTasks.length
      ? mobileTasks.map(function (task) { return taskCard(task, true); }).join("")
      : '<p class="muted">' + esc(t("emptyFilter")) + "</p>";
    var note = !can("manage_tasks") ? '<p class="faint" style="font-size:var(--fd-text-xs)">' + esc(t("workerTasks")) + "</p>" : "";
    return (
      '<div class="page-head"><div><div class="eyebrow">' + esc(t("tasks")) + "</div><h1>" + esc(t("tasksTitle")) + '</h1><p class="sub">' + esc(t("tasksLead", { open: open, done: done, late: late })) + "</p></div>" +
      '<div class="page-actions">' + add + "</div></div>" +
      '<div class="stack"><div class="only-mobile"><div class="seg" role="group" aria-label="' + esc(t("filter.group")) + '">' + filters + "</div></div>" +
      '<div class="board only-desktop">' + lanes + "</div>" +
      '<div class="stack only-mobile">' + mobile + "</div>" +
      note + "</div>" +
      taskModal()
    );
  }

  function taskMatches(task, filter) {
    if (filter === "mine") return !!(task.assignee && state.user && task.assignee.user_id === state.user.id);
    if (filter === "todo") return task.status !== "done";
    if (filter === "done") return task.status === "done";
    return true;
  }

  function taskModal() {
    var task = state.editingTask;
    var assignee = task && task.assignee ? task.assignee.user_id : "";
    var options = '<option value="">' + esc(t("unassigned")) + "</option>" + (state.members || [])
      .map(function (member) {
        return '<option value="' + esc(member.user_id) + '"' + (member.user_id === assignee ? " selected" : "") + ">" + esc(member.display_name) + "</option>";
      })
      .join("");
    if (task && task.assignee && !(state.members || []).some(function (member) { return member.user_id === task.assignee.user_id; })) {
      options += '<option value="' + esc(task.assignee.user_id) + '" selected>' + esc(personName(task.assignee)) + "</option>";
    }
    var remove = task && canManageTasks()
      ? '<button class="btn btn-danger" type="button" data-action="delete-task" data-id="' + esc(task.id) + '">' + esc(t("deleteTask")) + "</button>"
      : "";
    return (
      '<dialog class="modal" id="task-modal" aria-labelledby="task-dialog-title"><form data-form="task"><div class="modal-head"><h2 id="task-dialog-title">' + esc(task ? t("editTask") : t("addTask")) + '</h2><button class="btn btn-ghost icon-btn sm" type="button" data-action="close" aria-label="' + esc(t("cancel")) + '">' + icon("i-x") + "</button></div>" +
      '<div class="modal-body"><div id="form-error" class="notice error" role="alert" hidden></div>' +
      '<div class="field"><label for="task-title">' + esc(t("taskTitle")) + '</label><input class="input" id="task-title" maxlength="120" required value="' + esc(task ? task.title : "") + '" placeholder="' + esc(t("taskTitlePh")) + '"></div>' +
      '<div class="field"><label for="task-desc">' + esc(t("taskDesc")) + ' <span class="faint">' + esc(t("taskDescOptional")) + '</span></label><textarea class="textarea" id="task-desc" maxlength="2000" placeholder="' + esc(t("taskDescPh")) + '">' + esc(task && task.description ? task.description : "") + "</textarea></div>" +
      '<div class="form-grid cols-2"><div class="field"><label for="task-assignee">' + esc(t("assignee")) + '</label><select class="select" id="task-assignee">' + options + '</select></div>' +
      '<div class="field"><label for="task-due">' + esc(t("due")) + '</label><input class="input" id="task-due" type="date" value="' + esc(task && task.due_date ? task.due_date : "") + '"></div></div></div>' +
      '<div class="modal-foot">' + remove + '<button class="btn btn-secondary" type="button" data-action="close">' + esc(t("cancel")) + '</button><button class="btn btn-primary" type="submit">' + esc(task ? t("save") : t("createTask")) + "</button></div></form></dialog>"
    );
  }

  function renderChat() {
    var company = state.company;
    var info = state.advisor;
    if (!info) return '<div class="page-head"><h1>' + esc(t("advisorTitle")) + "</h1></div>";
    var remaining = Number(info.remaining_today);
    var cap = Number(info.daily_cap) || 15;
    var used = Math.max(0, Math.min(cap, cap - remaining));
    var messages = (state.aiMessages || [])
      .map(function (message) {
        var mine = message.role === "user";
        var refused = !mine && /nem tudok tanácsot|can’t give tax/i.test(message.content);
        var body = esc(message.content).replace(/\n/g, "<br>");
        return (
          '<div class="msg' + (mine ? " me" : " ai") + (refused ? " refuse" : "") + '">' +
          (mine ? "" : '<span class="ai-avatar" aria-hidden="true">' + icon("i-sparkles", "icon-sm") + "</span>") +
          '<div class="bubble"><p>' + body + '</p><span class="time">' + esc(formatWhen(message.created_at)) + "</span></div></div>"
        );
      })
      .join("");
    // The advisor is part of Super Company (bought by the owner on the EDUW Account page).
    var needsPlan = info.super_company === false;
    var planCard = needsPlan
      ? '<section class="card card-pad"><h2 class="card-title">' + esc(t("planTitle")) + '</h2><p class="muted" style="margin-top:4px">' + esc(t(company.role === "owner" ? "planOwner" : "planMember")) + "</p>" +
        (company.role === "owner" && info.upgrade_url ? '<p style="margin-top:12px"><a class="btn btn-ai" href="' + esc(info.upgrade_url) + '">' + icon("i-sparkles", "icon-sm") + " " + esc(t("planCta")) + "</a></p>" : "") + "</section>"
      : "";
    var thread = info.enabled
      ? '<div class="chat" aria-live="polite">' + (messages || '<p class="muted">' + esc(t("advisorEmpty")) + "</p>") + "</div>"
      : needsPlan ? planCard
      : '<div class="notice" role="status">' + icon("i-info") + "<span>" + esc(company.role === "owner" ? t("advisorOffOwner") : t("advisorOff")) + "</span></div>";
    var chips = (!can("view_money") ? ["chip.tasks", "chip.roles"] : ["chip.cash", "chip.tasks", "chip.roles"])
      .map(function (key) {
        return '<button class="chip" type="button" data-action="ai-chip" data-text="' + esc(t(key)) + '">' + esc(t(key)) + "</button>";
      })
      .join("");
    var composer = info.enabled
      ? '<form class="composer" data-form="advisor"><label class="sr-only" for="ask">' + esc(t("advisorAsk")) + '</label><textarea id="ask" rows="1" maxlength="1000" placeholder="' + esc(t("advisorPh")) + '"' + (remaining <= 0 ? " disabled" : "") + '></textarea><button class="btn btn-ai icon-btn" type="submit" aria-label="' + esc(t("send")) + '"' + (remaining <= 0 ? " disabled" : "") + ">" + icon("i-send") + "</button></form>" +
        '<p class="faint" style="font-size:var(--fd-text-xs)">' + esc(t(!can("view_money") ? "advisorHintWorker" : "advisorHint")) + "</p>" +
        (state.aiMessages.length ? '<button class="btn btn-ghost btn-sm" type="button" data-action="ai-clear">' + esc(t("advisorClear")) + "</button>" : "")
      : "";
    var toggle = company.role === "owner" && !needsPlan
      ? '<section class="card card-pad"><div class="row" style="flex-wrap:nowrap"><div><h2 class="card-title">' + esc(t("advisorSetting")) + '</h2><p class="muted" style="font-size:var(--fd-text-sm);margin-top:4px">' + esc(t("advisorSettingHelp")) + '</p></div><label class="switch"><span class="sr-only">' + esc(t("advisorToggle")) + '</span><input type="checkbox" data-action="ai-toggle"' + ((info.ai_switch != null ? info.ai_switch : info.enabled) ? " checked" : "") + '><span></span></label></div></section>'
      : "";
    return (
      '<div class="page-head"><div><div class="eyebrow">' + esc(t("advisor")) + ' · <span class="badge badge-ai plain">' + esc(t("advisorNew")) + "</span></div><h1>" + esc(t("advisorTitle")) + '</h1><p class="sub">' + esc(t("advisorLead", { name: company.name })) + "</p></div>" +
      '<div class="page-actions"><div style="min-width:180px"><div class="row" style="gap:8px;margin-bottom:6px;font-size:var(--fd-text-xs);color:var(--fd-ink-2)"><span>' + esc(t("advisorLeft")) + '</span><b class="num">' + esc(t("advisorMeter", { left: remaining, cap: cap })) + '</b></div><div class="meter" role="progressbar" aria-valuenow="' + used + '" aria-valuemin="0" aria-valuemax="' + cap + '" aria-label="' + esc(t("advisorLeft")) + '"><b style="width:' + Math.round((used / cap) * 100) + '%"></b></div></div></div></div>' +
      '<div class="stack-lg" style="max-width:860px"><div id="form-error" class="notice error" role="alert" hidden></div>' +
      '<div class="notice ai" role="note">' + icon("i-info") + "<span>" + esc(info.disclaimer || t("advisorDisclaimer")) + "</span></div>" +
      thread +
      (info.enabled ? '<div class="stack" style="gap:12px"><div class="chips" aria-label="' + esc(t("advisorChips")) + '">' + chips + "</div>" + composer + "</div>" : "") +
      toggle + "</div>"
    );
  }

  function renderMoney() {
    var company = state.company;
    var report = state.analytics;
    var ledger = state.ledger || { transactions: [], total: 0 };
    if (!report) {
      return '<div class="page-head"><h1>' + esc(t("moneyTitle")) + "</h1></div>";
    }
    var ranges = ["this_month", "last_month", "this_year", "all", "custom"];
    var rangeButtons = ranges
      .map(function (range) {
        return '<button type="button" data-action="money-range" data-range="' + range + '" aria-pressed="' + (state.moneyRange === range) + '">' + esc(t("range." + range)) + "</button>";
      })
      .join("");
    var windowLabel = report.from && report.to ? esc(report.from) + " – " + esc(report.to) : "";
    var custom =
      state.moneyRange === "custom"
        ? '<div class="row"><label class="sr-only" for="money-from">' + esc(t("entryDate")) + '</label><input class="input" id="money-from" type="date" value="' + esc(state.moneyFrom) + '"><input class="input" id="money-to" type="date" value="' + esc(state.moneyTo) + '"><button class="btn btn-secondary" type="button" data-action="apply-custom">' + esc(t("save")) + "</button></div>"
        : "";
    var maxBar = 0;
    report.monthly.forEach(function (month) {
      maxBar = Math.max(maxBar, month.income, month.expense);
    });
    if (maxBar < 1) maxBar = 1;
    var bars = report.monthly
      .map(function (month, index) {
        var current = index === report.monthly.length - 1 ? " cur" : "";
        return '<div class="col' + current + '"><div class="pair"><span class="b inc" style="height:' + (month.income / maxBar) * 100 + '%"></span><span class="b exp" style="height:' + (month.expense / maxBar) * 100 + '%"></span></div></div>';
      })
      .join("");
    var labels = report.monthly
      .map(function (month, index) {
        return '<span' + (index === report.monthly.length - 1 ? ' class="cur"' : "") + ">" + esc(monthShort(month.month)) + "</span>";
      })
      .join("");
    var maxNet = 0;
    report.categories.forEach(function (item) {
      maxNet = Math.max(maxNet, Math.abs(item.net));
    });
    var cats = report.categories
      .map(function (item) {
        var width = maxNet ? Math.round((Math.abs(item.net) / maxNet) * 100) : 0;
        return '<div class="catrow cat-' + item.category + '"><span class="cat cat-' + item.category + '"><i></i>' + esc(t("cat." + item.category)) + '</span><span class="amt num">' + esc(huf(item.net, true)) + '</span><span class="track" role="presentation"><b style="width:' + width + '%"></b></span></div>';
      })
      .join("");
    var cmp = report.comparison;
    var delta = cmp.net_delta;
    var recent = (report.recent || [])
      .map(function (tx) {
        return entryRow(tx);
      })
      .join("");
    var types = ["", "income", "expense"]
      .map(function (type) {
        var label = type ? t(type) : t("type.all");
        return '<button type="button" data-action="money-type" data-type="' + type + '" aria-pressed="' + (state.moneyType === type) + '">' + esc(label) + "</button>";
      })
      .join("");
    var catOptions = '<option value="">' + esc(t("cat.all")) + "</option>" + ["sales", "materials", "travel", "fees", "other"]
      .map(function (category) {
        return '<option value="' + category + '"' + (state.moneyCategory === category ? " selected" : "") + ">" + esc(t("cat." + category)) + "</option>";
      })
      .join("");
    var rows = (ledger.transactions || []).map(function (tx) {
      return ledgerRow(tx);
    }).join("");
    var mobileRows = (ledger.transactions || []).map(function (tx) {
      return entryRow(tx, can("edit_money"));
    }).join("");
    var empty = ledger.total === 0
      ? '<div class="card empty-card"><h2 class="card-title">' + esc(t("emptyLedger")) + '</h2><p class="muted">' + esc(t("emptyLedgerBody")) + "</p>" + (can("edit_money") ? '<button class="btn btn-primary" type="button" data-action="open-entry">' + icon("i-plus", "icon-sm") + " " + esc(t("addEntry")) + "</button>" : "") + "</div>"
      : "";
    var offset = state.moneyOffset || 0;
    var shown = (ledger.transactions || []).length;
    return (
      '<div class="page-head"><div><div class="eyebrow">' + esc(t("money")) + "</div><h1>" + esc(t("moneyTitle")) + '</h1><p class="sub">' + esc(t("moneyLead")) + "</p></div></div>" +
      '<div class="stack-lg">' + (can("edit_money")
        ? aiEntryPanel() +
          '<div class="row" style="justify-content:flex-start"><span class="faint">' + esc(t("aiEntryOr")) + '</span><button class="btn btn-primary" type="button" data-action="open-entry">' + icon("i-plus", "icon-sm") + " " + esc(t("addEntry")) + "</button></div>"
        : '<div class="notice" role="note">' + icon("i-info") + "<span>" + esc(t("moneyViewOnly")) + "</span></div>") +
      '<div class="toolbar"><div class="seg" role="group" aria-label="' + esc(t("range.group")) + '">' + rangeButtons + '</div><span class="faint">' + windowLabel + "</span></div>" + custom +
      '<div class="notice" role="note">' + icon("i-info") + "<span>" + esc(t("moneyDisclaimer")) + "</span></div>" +
      '<div class="stats four"><div class="card stat hero"><div class="k">' + icon("i-trend", "icon-sm") + esc(t("net")) + '</div><div class="v num' + (report.net < 0 ? " neg" : report.net > 0 ? " pos" : "") + '">' + esc(huf(report.net, true)) + '</div><div class="d">' + esc(t("netHint")) + "</div></div>" +
      '<div class="card stat"><div class="k">' + icon("i-down", "icon-sm") + esc(t("income")) + '</div><div class="v num pos">' + esc(huf(report.income, false)) + "</div></div>" +
      '<div class="card stat"><div class="k">' + icon("i-up", "icon-sm") + esc(t("expense")) + '</div><div class="v num">' + esc(huf(report.expense, false)) + "</div></div>" +
      '<div class="card stat"><div class="k">' + icon("i-coins", "icon-sm") + esc(t("cash")) + '</div><div class="v num">' + esc(huf(report.cash_position, true)) + '</div><div class="d">' + esc(t("cashHint")) + "</div></div></div>" +
      '<div class="grid-2"><section class="card card-pad" aria-labelledby="h-12"><div class="card-head"><h2 class="card-title" id="h-12">' + esc(t("chartTitle")) + '</h2><div class="legend"><span><i style="background:var(--fd-accent)"></i>' + esc(t("income")) + '</span><span><i style="background:var(--fd-border-strong)"></i>' + esc(t("expense")) + '</span></div></div>' +
      '<div class="bars" role="img" aria-label="' + esc(t("chartSummary")) + '">' + bars + '</div><div class="bar-labels" aria-hidden="true">' + labels + "</div></section>" +
      '<section class="card card-pad" aria-labelledby="h-cmp"><div class="card-head"><h2 class="card-title" id="h-cmp">' + esc(t("compareTitle")) + "</h2></div>" +
      '<div class="cmp"><span></span><span class="h">' + esc(monthShort(cmp.this_month.from.slice(0, 7))) + '</span><span class="h">' + esc(monthShort(cmp.last_month.from.slice(0, 7))) + "</span>" +
      '<span class="l">' + esc(t("income")) + '</span><span class="v num">' + esc(huf(cmp.this_month.income, false)) + '</span><span class="v num faint">' + esc(huf(cmp.last_month.income, false)) + "</span><hr>" +
      '<span class="l">' + esc(t("expense")) + '</span><span class="v num">' + esc(huf(cmp.this_month.expense, false)) + '</span><span class="v num faint">' + esc(huf(cmp.last_month.expense, false)) + "</span><hr>" +
      '<span class="l">' + esc(t("net")) + '</span><span class="v num">' + esc(huf(cmp.this_month.net, true)) + '</span><span class="v num faint">' + esc(huf(cmp.last_month.net, true)) + "</span></div>" +
      '<div style="margin-top:16px"><span class="delta' + (delta < 0 ? " down" : "") + '">' + esc(huf(delta, true)) + "</span> <span class=\"faint\">" + esc(t("deltaHint")) + "</span></div></section></div>" +
      '<div class="grid-2 rev"><section class="card card-pad" aria-labelledby="h-cat"><div class="card-head"><h2 class="card-title" id="h-cat">' + esc(t("categories")) + "</h2></div>" + cats + "</section>" +
      '<section aria-labelledby="h-recent"><div class="card-head"><h2 class="card-title" id="h-recent">' + esc(t("recent")) + '</h2><a class="btn btn-ghost btn-sm" href="#ledger">' + esc(t("allEntries")) + "</a></div><div class=\"table-wrap\"><div class=\"entry-list\">" + (recent || "") + "</div></div></section></div>" +
      '<section id="ledger" aria-labelledby="h-ledger"><div class="page-head"><div><h2 id="h-ledger">' + esc(t("ledgerTitle")) + '</h2><p class="sub">' + esc(t("ledgerLead")) + "</p></div></div>" +
      '<div class="toolbar"><div class="seg" role="group" aria-label="' + esc(t("col.type")) + '">' + types + '</div><label class="sr-only" for="money-cat">' + esc(t("category")) + '</label><select class="select" id="money-cat" data-action="money-category" style="width:auto;min-width:200px">' + catOptions + "</select></div>" +
      empty +
      (ledger.total ? '<div class="table-wrap only-desktop"><table class="table"><caption class="sr-only">' + esc(t("ledgerTitle")) + "</caption><thead><tr><th scope=\"col\">" + esc(t("col.date")) + "</th><th scope=\"col\">" + esc(t("col.type")) + "</th><th scope=\"col\">" + esc(t("col.category")) + "</th><th scope=\"col\">" + esc(t("col.note")) + "</th><th scope=\"col\">" + esc(t("col.by")) + '</th><th scope="col" class="r">' + esc(t("col.amount")) + "</th><th></th></tr></thead><tbody>" + rows + "</tbody></table></div>" +
        '<div class="table-wrap only-mobile"><div class="entry-list">' + mobileRows + "</div></div>" +
        '<div class="pager"><span>' + esc(t("entries", { n: ledger.total })) + '</span><div style="display:flex;gap:8px"><button class="btn btn-secondary btn-sm" type="button" data-action="money-page" data-offset="' + Math.max(0, offset - 50) + '"' + (offset === 0 ? " disabled" : "") + ">" + esc(t("prev")) + '</button><button class="btn btn-secondary btn-sm" type="button" data-action="money-page" data-offset="' + (offset + 50) + '"' + (offset + shown >= ledger.total ? " disabled" : "") + ">" + esc(t("next")) + "</button></div></div>" : "") +
      '<div class="notice" role="note">' + icon("i-info") + "<span>" + esc(t("moneyDisclaimer")) + "</span></div></section></div>" +
      entryModal()
    );
  }

  function aiEntryPanel() {
    var proposal = state.aiEntry;
    var busy = state.aiEntryBusy;
    var list = "";
    var foot = "";
    var reply = "";
    if (proposal) {
      var entries = proposal.entries || [];
      if (entries.length) {
        list = '<div class="entry-list">' + entries
          .map(function (tx, index) {
            var signed = tx.type === "income" ? huf(tx.amount, true) : huf(-tx.amount, true);
            return '<div class="entry ' + (tx.type === "income" ? "in" : "out") + '"><span class="ico">' + icon(tx.type === "income" ? "i-down" : "i-up") + '</span><span class="t">' + esc(tx.note || t("cat." + tx.category)) + '</span><span class="a num">' + esc(signed) + '</span><span class="m">' + esc(tx.entry_date) + " · " + esc(t(tx.type)) + " · " + esc(t("cat." + tx.category)) + '</span><span class="a2"><button class="btn btn-ghost icon-btn sm" type="button" data-action="ai-entry-drop" data-index="' + index + '" aria-label="' + esc(t("aiEntryDrop")) + '">' + icon("i-x", "icon-sm") + "</button></span></div>";
          })
          .join("") + "</div>";
        foot = '<div class="row" style="justify-content:flex-start"><button class="btn btn-primary" type="button" data-action="ai-entry-save"' + (busy ? " disabled" : "") + ">" + icon("i-check", "icon-sm") + " " + esc(t("aiEntrySave", { n: entries.length })) + '</button><button class="btn btn-secondary" type="button" data-action="ai-entry-cancel"' + (busy ? " disabled" : "") + ">" + esc(t("aiEntryCancel")) + "</button></div>";
      }
      if (proposal.reply) {
        var advisorLink = entries.length ? "" : ' <a href="#/companies/' + encodeURIComponent(state.company.id) + '/chat">' + esc(t("aiEntryToAdvisor")) + "</a>";
        reply = '<div class="notice ai" role="status">' + icon("i-sparkles") + "<span>" + esc(proposal.reply) + advisorLink + "</span></div>";
      }
    }
    var error = state.aiEntryError ? '<div class="notice error" role="alert">' + esc(state.aiEntryError) + "</div>" : "";
    return (
      '<section class="card card-pad" aria-labelledby="h-ai-entry"><div class="card-head"><h2 class="card-title" id="h-ai-entry">' + esc(t("aiEntryTitle")) + ' <span class="badge badge-ai plain">AI</span></h2></div>' +
      '<div class="stack"><p class="muted" style="font-size:var(--fd-text-sm)">' + esc(t("aiEntryLead")) + "</p>" +
      '<form class="composer" data-form="ai-entries"><label class="sr-only" for="ai-entry-text">' + esc(t("aiEntryTitle")) + '</label><textarea id="ai-entry-text" rows="2" maxlength="1000" placeholder="' + esc(t("aiEntryPh")) + '"' + (busy ? " disabled" : "") + ">" + esc(state.aiEntryText) + '</textarea><button class="btn btn-ai icon-btn" type="submit" aria-label="' + esc(t("aiEntryAsk")) + '"' + (busy ? " disabled" : "") + ">" + icon(busy ? "i-clock" : "i-send") + "</button></form>" +
      error + reply + list + foot + "</div></section>"
    );
  }

  async function saveAiEntries() {
    var proposal = state.aiEntry;
    if (!proposal || !proposal.entries || !proposal.entries.length) return;
    var companyId = state.company.id;
    state.aiEntryBusy = true;
    state.aiEntryError = "";
    render();
    var saved = 0;
    try {
      while (proposal.entries.length) {
        var tx = proposal.entries[0];
        await FirmaDeskApi.post("/api/companies/" + encodeURIComponent(companyId) + "/transactions", {
          type: tx.type,
          amount: tx.amount,
          entry_date: tx.entry_date,
          category: tx.category,
          note: tx.note || "",
        });
        proposal.entries.shift();
        saved++;
      }
      state.aiEntry = null;
      state.aiEntryText = "";
      state.aiEntryBusy = false;
      queueFlash(t("aiEntrySaved", { n: saved }));
      await navigate();
    } catch (err) {
      state.aiEntryBusy = false;
      if (err.status === 401) return signedOut();
      state.aiEntryError = errText(err);
      if (saved) await loadMoney(companyId).catch(function () {});
      render();
    }
  }

  // ---------- Permissions (base role + custom roles) ----------
  var ALL_PERMS = ["view_money", "edit_money", "manage_tasks", "invite_people", "remove_members", "manage_roles"];
  var BASE_PERMS = {
    owner: ALL_PERMS,
    manager: ["view_money", "edit_money", "manage_tasks", "invite_people", "remove_members"],
    worker: [],
  };
  var ROLE_COLORS = ["#5865f2", "#3ba55c", "#f0b232", "#eb459e", "#ed4245", "#1abc9c", "#9b59b6", "#e67e22", "#607d8b", "#2f3136"];

  function can(permission, company) {
    company = company || state.company;
    if (!company) return false;
    var list = company.permissions || BASE_PERMS[company.role] || [];
    return list.indexOf(permission) !== -1;
  }

  function roleById(id) {
    var roles = (state.rolesInfo && state.rolesInfo.roles) || [];
    for (var i = 0; i < roles.length; i++) if (roles[i].id === id) return roles[i];
    return null;
  }

  function canGrantRole(role) {
    if (!state.company || !role) return false;
    if (state.company.role === "owner") return true;
    return role.permissions.every(function (name) { return can(name); });
  }

  function roleChip(role) {
    return '<span class="role-chip"><i style="background:' + esc(role.color) + '"></i>' + esc(role.name) + "</span>";
  }

  async function loadRoles(id) {
    state.rolesInfo = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(id) + "/roles");
  }

  // ---------- Team chat ----------
  var chatTimer = null;
  var chatTick = 0;

  async function loadTeamChat(id, convo) {
    var members = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(id) + "/members");
    state.members = members.members || [];
    var overview = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(id) + "/chat");
    state.chatOverview = overview.conversations || [];
    var key = convo || "general";
    if (key !== "general" && (key === state.user.id || !state.members.some(function (m) { return m.user_id === key; }))) key = "general";
    state.chatKey = key;
    state.chatPicked = !!convo;
    state.chatCompany = id;
    var query = key === "general" ? "" : "?with=" + encodeURIComponent(key);
    var thread = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(id) + "/chat/messages" + query);
    state.chatMessages = thread.messages || [];
  }

  function chatTime(ms) {
    var d = new Date(ms);
    var now = new Date();
    var sameDay = d.toDateString() === now.toDateString();
    var time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(d);
    if (sameDay) return t("chatToday", { time: time });
    return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(d) + " · " + time;
  }

  function chatLogHtml() {
    var msgs = state.chatMessages || [];
    if (!msgs.length) {
      return '<div class="chat-empty"><span class="chat-hash lg" aria-hidden="true">' + (state.chatKey === "general" ? "#" : icon("i-message")) + "</span><p>" + esc(state.chatKey === "general" ? t("chatEmptyGeneral") : t("chatEmptyDm")) + "</p></div>";
    }
    var html = "";
    var prev = null;
    msgs.forEach(function (m) {
      var name = m.sender.display_name || t("former");
      var grouped = prev && prev.sender.user_id === m.sender.user_id && m.created_at - prev.created_at < 5 * 60 * 1000;
      if (grouped) {
        html += '<div class="cmsg cont"><span class="cmsg-gap" aria-hidden="true"></span><div class="cmsg-body"><div class="cmsg-text">' + esc(m.content) + "</div></div></div>";
      } else {
        html +=
          '<div class="cmsg"><span class="avatar ' + avatarClass(m.sender.user_id) + '" aria-hidden="true">' + esc(initials(name)) + "</span>" +
          '<div class="cmsg-body"><div class="cmsg-head"><span class="n">' + esc(name) + '</span><span class="tm">' + esc(chatTime(m.created_at)) + "</span></div>" +
          '<div class="cmsg-text">' + esc(m.content) + "</div></div></div>";
      }
      prev = m;
    });
    return html;
  }

  function updateChatLog(forceBottom) {
    var log = document.getElementById("chat-log");
    if (!log) return;
    var nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 120;
    log.innerHTML = chatLogHtml();
    if (forceBottom || nearBottom) log.scrollTop = log.scrollHeight;
  }

  function renderTeamChat() {
    var company = state.company;
    var base = "#/companies/" + encodeURIComponent(company.id) + "/messages";
    var last = {};
    (state.chatOverview || []).forEach(function (c) { last[c.key] = c.last; });
    function preview(key, fallback) {
      var l = last[key];
      if (!l) return fallback || "";
      return (l.sender_id === state.user.id ? t("chatYou") + ": " : "") + l.preview;
    }
    function item(key, label, avatarHtml, sub) {
      var current = state.chatKey === key;
      return (
        '<a class="chat-item' + (current ? " active" : "") + '" href="' + base + "/" + encodeURIComponent(key) + '"' + (current ? ' aria-current="page"' : "") + ">" + avatarHtml +
        '<span class="chat-item-t"><span class="n">' + esc(label) + "</span>" + (sub ? '<span class="p">' + esc(sub) + "</span>" : "") + "</span></a>"
      );
    }
    var others = (state.members || []).filter(function (m) { return m.user_id !== state.user.id; });
    others.sort(function (a, b) {
      var la = last[a.user_id] ? last[a.user_id].created_at : 0;
      var lb = last[b.user_id] ? last[b.user_id].created_at : 0;
      if (la !== lb) return lb - la;
      return a.display_name.localeCompare(b.display_name);
    });
    var list =
      '<div class="chat-sec">' + esc(t("chatChannels")) + "</div>" +
      item("general", t("chatGeneral"), '<span class="chat-hash" aria-hidden="true">#</span>', preview("general", t("chatGeneralSub"))) +
      '<div class="chat-sec">' + esc(t("chatDirect")) + "</div>" +
      (others.length
        ? others.map(function (m) {
            return item(m.user_id, m.display_name, '<span class="avatar sm ' + avatarClass(m.user_id) + '" aria-hidden="true">' + esc(initials(m.display_name)) + "</span>", preview(m.user_id, t("role." + m.role)));
          }).join("")
        : '<p class="faint chat-none">' + esc(t("chatNoOthers")) + "</p>");
    var head;
    if (state.chatKey === "general") {
      head = '<span class="chat-hash" aria-hidden="true">#</span><div><h2>' + esc(t("chatGeneral")) + '</h2><p class="faint">' + esc(t("chatGeneralHead", { name: company.name })) + "</p></div>";
    } else {
      var other = others.filter(function (m) { return m.user_id === state.chatKey; })[0] || { display_name: "", role: "worker", user_id: state.chatKey };
      head = '<span class="avatar ' + avatarClass(other.user_id) + '" aria-hidden="true">' + esc(initials(other.display_name)) + "</span><div><h2>" + esc(other.display_name) + "</h2><p>" + roleBadge(other.role) + "</p></div>";
    }
    var placeholder = state.chatKey === "general" ? t("chatPhGeneral") : t("chatPhDm");
    return (
      '<div class="page-head chat-page-head"><div><div class="eyebrow">' + esc(t("chat")) + "</div><h1>" + esc(t("chatTitle")) + '</h1><p class="sub">' + esc(t("chatLead")) + "</p></div></div>" +
      '<div class="chat-app' + (state.chatPicked ? " open" : "") + '">' +
      '<nav class="chat-list card" aria-label="' + esc(t("chatConversations")) + '">' + list + "</nav>" +
      '<section class="chat-thread card" aria-label="' + esc(t("chatConversation")) + '">' +
      '<header class="chat-head"><a class="btn btn-ghost icon-btn sm only-mobile chat-back" href="' + base + '" aria-label="' + esc(t("chatBack")) + '">' + icon("i-chevron", "icon-sm flip") + "</a>" + head + "</header>" +
      '<div class="chat-log" id="chat-log" aria-live="polite">' + chatLogHtml() + "</div>" +
      '<div id="chat-error" class="notice error" role="alert" hidden></div>' +
      '<form class="composer chat-composer" data-form="team-chat"><label class="sr-only" for="chat-text">' + esc(placeholder) + '</label><textarea id="chat-text" rows="1" maxlength="2000" placeholder="' + esc(placeholder) + '"></textarea><button class="btn btn-primary icon-btn" type="submit" aria-label="' + esc(t("send")) + '">' + icon("i-send") + "</button></form>" +
      "</section></div>"
    );
  }

  function stopChatPolling() {
    if (chatTimer) clearInterval(chatTimer);
    chatTimer = null;
  }

  function startChatPolling() {
    stopChatPolling();
    chatTick = 0;
    chatTimer = setInterval(pollChat, 4000);
  }

  async function pollChat() {
    if (state.route.name !== "messages" || !state.company) return stopChatPolling();
    if (typeof document !== "undefined" && document.hidden) return;
    var id = state.company.id;
    var key = state.chatKey;
    var msgs = state.chatMessages || [];
    var after = msgs.length ? msgs[msgs.length - 1].created_at : 0;
    try {
      var query = "?after=" + after + (key === "general" ? "" : "&with=" + encodeURIComponent(key));
      var res = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(id) + "/chat/messages" + query);
      if (state.route.name !== "messages" || state.chatKey !== key || !state.company || state.company.id !== id) return;
      var seen = {};
      msgs.forEach(function (m) { seen[m.id] = true; });
      var fresh = (res.messages || []).filter(function (m) { return !seen[m.id]; });
      if (fresh.length) {
        state.chatMessages = msgs.concat(fresh);
        updateChatLog(false);
      }
      chatTick++;
      if (chatTick % 3 === 0) {
        var overview = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(id) + "/chat");
        var before = JSON.stringify(state.chatOverview || []);
        state.chatOverview = overview.conversations || [];
        if (before !== JSON.stringify(state.chatOverview)) refreshChatList();
      }
    } catch (err) {
      if (err.status === 401) return signedOut();
    }
  }

  function refreshChatList() {
    var listEl = document.querySelector(".chat-list");
    if (!listEl) return;
    var holder = document.createElement("div");
    holder.innerHTML = renderTeamChat();
    var fresh = holder.querySelector(".chat-list");
    if (fresh) listEl.innerHTML = fresh.innerHTML;
  }

  async function sendTeamChat() {
    var box = document.getElementById("chat-text");
    var text = box ? box.value.trim() : "";
    if (!text) return;
    var errBox = document.getElementById("chat-error");
    if (errBox) errBox.hidden = true;
    var payload = { content: text };
    if (state.chatKey !== "general") payload["with"] = state.chatKey;
    box.value = "";
    try {
      var sent = await FirmaDeskApi.post("/api/companies/" + encodeURIComponent(state.company.id) + "/chat/messages", payload);
      state.chatMessages = (state.chatMessages || []).concat([sent.message]);
      updateChatLog(true);
      var key = state.chatKey;
      state.chatOverview = (state.chatOverview || []).filter(function (c) { return c.key !== key; }).concat([
        { key: key, last: { sender_id: state.user.id, preview: text.slice(0, 120), created_at: sent.message.created_at } },
      ]);
      refreshChatList();
    } catch (err) {
      if (err.status === 401) return signedOut();
      box.value = text;
      if (errBox) {
        errBox.hidden = false;
        errBox.textContent = errText(err);
      }
    }
    box.focus();
  }

  // ---------- Roles page ----------
  function permissionBoxes(prefix, selected, disabledAll) {
    var mine = (state.rolesInfo && state.rolesInfo.my_permissions) || [];
    return ALL_PERMS.map(function (name) {
      var id = prefix + "-" + name;
      var locked = disabledAll || (state.company.role !== "owner" && mine.indexOf(name) === -1);
      return (
        '<label class="perm" for="' + esc(id) + '"><input type="checkbox" id="' + esc(id) + '" name="perm" value="' + name + '"' + (selected.indexOf(name) !== -1 ? " checked" : "") + (locked ? " disabled" : "") + ">" +
        '<span><span class="perm-n">' + esc(t("perm." + name)) + '</span><span class="perm-d">' + esc(t("perm." + name + ".d")) + "</span></span></label>"
      );
    }).join("");
  }

  function colorSwatches(prefix, current) {
    return (
      '<div class="swatches" role="radiogroup" aria-label="' + esc(t("roleColor")) + '">' +
      ROLE_COLORS.map(function (color, index) {
        var id = prefix + "-c" + index;
        return '<label class="swatch" for="' + esc(id) + '" title="' + esc(color) + '"><input type="radio" id="' + esc(id) + '" name="color" value="' + color + '"' + (color === current ? " checked" : "") + '><span style="background:' + color + '"></span><span class="sr-only">' + esc(color) + "</span></label>";
      }).join("") +
      "</div>"
    );
  }

  function renderRoles() {
    var company = state.company;
    var info = state.rolesInfo || { roles: [], can_manage: false };
    var manage = !!info.can_manage;
    var peopleHref = "#/companies/" + encodeURIComponent(company.id) + "/people";
    var baseCard =
      '<section class="card card-pad"><h2 class="card-title">' + esc(t("baseRoles")) + '</h2><div class="base-roles">' +
      ["owner", "manager", "worker"].map(function (role) {
        return '<div class="base-role">' + roleBadge(role) + '<p class="muted">' + esc(t("baseRole." + role)) + "</p></div>";
      }).join("") +
      "</div></section>";
    var create = manage
      ? '<section class="card card-pad" aria-labelledby="h-new-role"><h2 class="card-title" id="h-new-role">' + icon("i-plus", "icon-sm") + " " + esc(t("roleCreate")) + "</h2>" +
        '<form class="stack role-form" data-form="role-new"><div class="form-error notice error" role="alert" hidden></div>' +
        '<div class="field"><label for="role-new-name">' + esc(t("roleName")) + '</label><input class="input" id="role-new-name" name="name" maxlength="30" required placeholder="' + esc(t("roleNamePh")) + '"></div>' +
        '<div class="field"><span class="label">' + esc(t("roleColor")) + "</span>" + colorSwatches("role-new", ROLE_COLORS[0]) + "</div>" +
        '<fieldset class="perms"><legend class="label">' + esc(t("rolePerms")) + "</legend>" + permissionBoxes("role-new", [], false) + "</fieldset>" +
        '<div><button class="btn btn-primary" type="submit">' + icon("i-plus", "icon-sm") + " " + esc(t("roleCreateGo")) + "</button></div></form></section>"
      : '<div class="notice" role="note">' + icon("i-info") + "<span>" + esc(t("rolesReadOnly")) + "</span></div>";
    var list = (info.roles || []).map(function (role) {
      var count = (role.member_ids || []).length;
      var names = (role.member_ids || []).map(function (id) {
        var m = (state.members || []).filter(function (x) { return x.user_id === id; })[0];
        return m ? m.display_name : null;
      }).filter(Boolean);
      var who = names.length ? names.join(", ") : t("roleNobody");
      var editable = manage && canGrantRole(role);
      var body = editable
        ? '<form class="stack role-form" data-form="role-edit" data-id="' + esc(role.id) + '"><div class="form-error notice error" role="alert" hidden></div>' +
          '<div class="field"><label for="role-' + esc(role.id) + '-name">' + esc(t("roleName")) + '</label><input class="input" id="role-' + esc(role.id) + '-name" name="name" maxlength="30" required value="' + esc(role.name) + '"></div>' +
          '<div class="field"><span class="label">' + esc(t("roleColor")) + "</span>" + colorSwatches("role-" + role.id, role.color) + "</div>" +
          '<fieldset class="perms"><legend class="label">' + esc(t("rolePerms")) + "</legend>" + permissionBoxes("role-" + role.id, role.permissions, false) + "</fieldset>" +
          '<div class="row" style="justify-content:flex-start"><button class="btn btn-primary" type="submit">' + esc(t("save")) + '</button><button class="btn btn-ghost" type="button" data-action="delete-role" data-id="' + esc(role.id) + '" data-name="' + esc(role.name) + '">' + icon("i-trash", "icon-sm") + " " + esc(t("roleDelete")) + "</button></div></form>"
        : '<ul class="perm-list">' + (role.permissions.length ? role.permissions.map(function (name) { return "<li>" + icon("i-check", "icon-sm") + " " + esc(t("perm." + name)) + "</li>"; }).join("") : "<li class=\"faint\">" + esc(t("roleNoPerms")) + "</li>") + "</ul>";
      return (
        '<details class="card role-card"' + (state.openRole === role.id ? " open" : "") + ' data-role="' + esc(role.id) + '"><summary><span class="role-dot" style="background:' + esc(role.color) + '" aria-hidden="true"></span><span class="role-t"><span class="n">' + esc(role.name) + '</span><span class="faint">' + esc(t("roleMembers", { n: count })) + " · " + esc(who) + "</span></span>" + icon("i-chevron", "icon-sm faint chev") + "</summary>" +
        '<div class="role-body">' + body + "</div></details>"
      );
    }).join("");
    return (
      '<div class="page-head"><div><div class="eyebrow">' + esc(t("roles")) + "</div><h1>" + esc(t("rolesTitle")) + '</h1><p class="sub">' + esc(t("rolesLead")) + '</p></div><div class="page-actions"><a class="btn btn-secondary" href="' + peopleHref + '">' + icon("i-users", "icon-sm") + " " + esc(t("rolesToPeople")) + "</a></div></div>" +
      '<div class="stack-lg">' + create +
      '<section aria-labelledby="h-roles"><div class="card-head"><h2 class="card-title" id="h-roles">' + esc(t("customRoles")) + '</h2><span class="faint" style="font-size:var(--fd-text-sm)">' + esc(t("roleCount", { n: (info.roles || []).length })) + "</span></div>" +
      (list ? '<div class="stack">' + list + "</div>" : '<div class="card empty-card"><h3 class="card-title">' + esc(t("rolesEmpty")) + '</h3><p class="muted">' + esc(t("rolesEmptyBody")) + "</p></div>") +
      "</section>" + baseCard + "</div>"
    );
  }

  function readRoleForm(form) {
    var name = (form.querySelector('input[name="name"]') || {}).value || "";
    var color = form.querySelector('input[name="color"]:checked');
    var perms = Array.prototype.slice.call(form.querySelectorAll('input[name="perm"]:checked')).map(function (el) { return el.value; });
    return { name: name, color: color ? color.value : ROLE_COLORS[0], permissions: perms };
  }

  function memberRolesModal() {
    var target = (state.members || []).filter(function (m) { return m.user_id === state.rolesTarget; })[0];
    if (!target) return '<dialog class="modal" id="member-roles-modal"></dialog>';
    var roles = (state.rolesInfo && state.rolesInfo.roles) || [];
    var have = target.custom_role_ids || [];
    var rolesHref = "#/companies/" + encodeURIComponent(state.company.id) + "/roles";
    var boxes = roles.length
      ? roles.map(function (role) {
          var id = "mr-" + role.id;
          var locked = !canGrantRole(role);
          return '<label class="perm" for="' + esc(id) + '"><input type="checkbox" id="' + esc(id) + '" name="member-role" value="' + esc(role.id) + '"' + (have.indexOf(role.id) !== -1 ? " checked" : "") + (locked ? " disabled" : "") + '><span><span class="perm-n"><span class="role-dot" style="background:' + esc(role.color) + '" aria-hidden="true"></span> ' + esc(role.name) + '</span><span class="perm-d">' + esc(role.permissions.length ? role.permissions.map(function (n) { return t("perm." + n); }).join(", ") : t("roleNoPerms")) + "</span></span></label>";
        }).join("")
      : '<p class="muted">' + esc(t("rolesEmptyBody")) + "</p>";
    return (
      '<dialog class="modal" id="member-roles-modal" aria-labelledby="mr-title"><form data-form="member-roles"><div class="modal-head"><h2 id="mr-title">' + esc(t("addRoleFor", { name: target.display_name })) + '</h2><button class="btn btn-ghost icon-btn sm" type="button" data-action="close" aria-label="' + esc(t("cancel")) + '">' + icon("i-x") + "</button></div>" +
      '<div class="modal-body"><div id="form-error" class="notice error" role="alert" hidden></div><div class="stack">' + boxes + '</div><p style="margin-top:12px"><a href="' + rolesHref + '">' + icon("i-plus", "icon-sm") + " " + esc(t("roleCreate")) + "</a></p></div>" +
      '<div class="modal-foot"><button class="btn btn-secondary" type="button" data-action="close">' + esc(t("cancel")) + '</button><button class="btn btn-primary" type="submit"' + (roles.length ? "" : " disabled") + ">" + esc(t("save")) + "</button></div></form></dialog>"
    );
  }

  function entryRow(tx, withActions) {
    var signed = tx.type === "income" ? huf(tx.amount, true) : huf(-tx.amount, true);
    var cls = tx.type === "income" ? "in" : "out";
    var actions = withActions
      ? '<span class="a2"><button class="btn btn-ghost icon-btn sm" type="button" data-action="edit-entry" data-id="' + esc(tx.id) + '" aria-label="' + esc(t("edit")) + '">' + icon("i-pencil", "icon-sm") + '</button><button class="btn btn-ghost icon-btn sm" type="button" data-action="delete-entry" data-id="' + esc(tx.id) + '" aria-label="' + esc(t("deleteEntry")) + '">' + icon("i-trash", "icon-sm") + "</button></span>"
      : "";
    return '<div class="entry ' + cls + '"><span class="ico">' + icon(tx.type === "income" ? "i-down" : "i-up") + '</span><span class="t">' + esc(tx.note || t("cat." + tx.category)) + '</span><span class="a num">' + esc(signed) + '</span><span class="m">' + esc(tx.entry_date) + " · " + esc(t("cat." + tx.category)) + "</span>" + actions + "</div>";
  }

  function ledgerRow(tx) {
    var signed = tx.type === "income" ? huf(tx.amount, true) : huf(-tx.amount, true);
    return "<tr><td class=\"num\">" + esc(tx.entry_date) + "</td><td>" + roleish(tx.type) + '</td><td><span class="cat cat-' + tx.category + '"><i></i>' + esc(t("cat." + tx.category)) + "</span></td><td>" + esc(tx.note || "") + "</td><td>" + esc(personName(tx.created_by)) + '</td><td class="r amt num">' + esc(signed) + '</td><td class="r">' + (can("edit_money") ? '<div class="row-actions"><button class="btn btn-ghost icon-btn sm" type="button" data-action="edit-entry" data-id="' + esc(tx.id) + '" aria-label="' + esc(t("edit")) + '">' + icon("i-pencil", "icon-sm") + '</button><button class="btn btn-ghost icon-btn sm" type="button" data-action="delete-entry" data-id="' + esc(tx.id) + '" aria-label="' + esc(t("deleteEntry")) + '">' + icon("i-trash", "icon-sm") + "</button></div>" : "") + "</td></tr>";
  }

  function roleish(type) {
    return '<span class="badge badge-' + (type === "income" ? "income" : "expense") + '">' + esc(t(type)) + "</span>";
  }

  function entryModal() {
    var tx = state.editingTx;
    var type = tx ? tx.type : "income";
    var today = FirmaDeskDates.budapestParts(new Date()).iso;
    var category = tx ? tx.category : type === "income" ? "sales" : "materials";
    var options = ["sales", "materials", "travel", "fees", "other"]
      .map(function (item) {
        return '<option value="' + item + '"' + (item === category ? " selected" : "") + ">" + esc(t("cat." + item)) + "</option>";
      })
      .join("");
    return (
      '<dialog class="modal" id="entry-modal" aria-labelledby="entry-title"><form data-form="entry"><div class="modal-head"><h2 id="entry-title">' + esc(tx ? t("editEntry") : t("addEntry")) + '</h2><button class="btn btn-ghost icon-btn sm" type="button" data-action="close" aria-label="' + esc(t("cancel")) + '">' + icon("i-x") + "</button></div>" +
      '<div class="modal-body"><div id="form-error" class="notice error" role="alert" hidden></div>' +
      '<div class="seg-type" role="radiogroup" aria-label="' + esc(t("col.type")) + '">' +
      '<label><input type="radio" name="entry-type" value="income"' + (type === "income" ? " checked" : "") + "><span>" + icon("i-down", "icon-sm") + " " + esc(t("income")) + "</span></label>" +
      '<label><input type="radio" name="entry-type" value="expense"' + (type === "expense" ? " checked" : "") + "><span>" + icon("i-up", "icon-sm") + " " + esc(t("expense")) + "</span></label></div>" +
      '<div class="form-grid cols-2"><div class="field"><label for="entry-amount">' + esc(t("amount")) + '</label><div class="input-affix"><input class="input num" id="entry-amount" inputmode="numeric" value="' + (tx ? esc(String(tx.amount)) : "") + '"><span class="affix">$</span></div></div>' +
      '<div class="field"><label for="entry-date">' + esc(t("entryDate")) + '</label><input class="input" id="entry-date" type="date" value="' + esc(tx ? tx.entry_date : today) + '"></div></div>' +
      '<div class="field"><label for="entry-category">' + esc(t("category")) + '</label><select class="select" id="entry-category">' + options + "</select></div>" +
      '<div class="field"><label for="entry-note">' + esc(t("note")) + ' <span class="faint">' + esc(t("noteOptional")) + '</span></label><input class="input" id="entry-note" maxlength="500" value="' + esc(tx && tx.note ? tx.note : "") + '" placeholder="' + esc(t("notePh")) + '"></div></div>' +
      '<div class="modal-foot"><button class="btn btn-secondary" type="button" data-action="close">' + esc(t("cancel")) + '</button><button class="btn btn-primary" type="submit">' + esc(t("save")) + "</button></div></form></dialog>"
    );
  }

  function joinCard(code, opts) {
    var qr = "";
    try {
      qr = FirmaDeskQR.svg(code);
    } catch (err) {
      qr = "";
    }
    return (
      '<section class="join" aria-labelledby="h-join"><div class="join-body row"><div class="stack" style="justify-items:center;text-align:center;align-content:center;gap:16px">' +
      '<div><h2 class="card-title" id="h-join">' + esc(opts.title) + '</h2><p class="muted" style="font-size:var(--fd-text-sm);margin-top:4px;max-width:44ch">' + esc(opts.help) + "</p></div>" +
      '<div class="code num">' + esc(code) + "</div>" +
      '<div class="row" style="justify-content:center"><button class="btn btn-primary" type="button" data-action="copy" data-code="' + esc(code) + '">' + icon("i-copy", "icon-sm") + ' <span data-copy-label>' + esc(opts.copyLabel) + "</span></button>" +
      (opts.rotate ? '<button class="btn btn-secondary" type="button" data-action="open-rotate">' + icon("i-refresh", "icon-sm") + " " + esc(t("rotate")) + "</button>" : "") +
      "</div>" +
      (opts.uses != null ? '<p class="faint" style="font-size:var(--fd-text-xs)">' + esc(t("uses", { n: opts.uses })) + "</p>" : "") +
      (opts.rotateHint ? '<p class="faint" style="font-size:var(--fd-text-xs)">' + esc(t("rotateHint")) + "</p>" : "") +
      '</div><figure class="qr" aria-label="' + esc(t("qrLabel")) + '">' + qr + "</figure></div></section>"
    );
  }

  function renderPeople() {
    var company = state.company;
    var isOwner = company.role === "owner";
    var isManager = company.role === "manager";
    var seeEmail = can("invite_people");
    var manageRoles = can("manage_roles");
    var codeBlock = "";
    if (can("invite_people") && state.joinCode && state.joinCode.code) {
      codeBlock = joinCard(state.joinCode.code, {
        title: t("joinTitlePeople"),
        help: t("joinHelpPeople"),
        copyLabel: t("copyCode"),
        rotate: isOwner,
        rotateHint: true,
        uses: state.joinCode.use_count,
      });
    }
    function roleControl(member, suffix) {
      if (!(isOwner && member.role !== "owner")) {
        return '<span class="faint" style="font-size:var(--fd-text-xs)">' + esc(t("role." + member.role)) + "</span>";
      }
      var id = "role-" + member.user_id + suffix;
      return (
        '<label class="sr-only" for="' + esc(id) + '">' + esc(member.display_name) + "</label>" +
        '<select class="select" id="' + esc(id) + '" data-action="role" data-user="' + esc(member.user_id) + '" style="min-height:36px;width:auto">' +
        '<option value="manager"' + (member.role === "manager" ? " selected" : "") + ">" + esc(t("role.manager")) + "</option>" +
        '<option value="worker"' + (member.role === "worker" ? " selected" : "") + ">" + esc(t("role.worker")) + "</option></select>"
      );
    }
    var rows = state.members.map(function (member) {
      var self = member.user_id === state.user.id;
      var canRemove = !self && ((isOwner && member.role !== "owner") || (can("remove_members") && member.role === "worker"));
      var chips = (member.custom_role_ids || []).map(roleById).filter(Boolean).map(roleChip).join("");
      var addRole = manageRoles && member.role !== "owner"
        ? '<button class="btn btn-secondary btn-sm add-role" type="button" data-action="member-roles" data-user="' + esc(member.user_id) + '" aria-label="' + esc(t("addRoleFor", { name: member.display_name })) + '">' + icon("i-plus", "icon-sm") + " " + esc(t("addRole")) + "</button>"
        : "";
      var removeBtn = canRemove
        ? '<button class="btn btn-ghost icon-btn sm" type="button" data-action="remove" data-user="' + esc(member.user_id) + '" data-name="' + esc(member.display_name) + '" aria-label="' + esc(t("remove") + " " + member.display_name) + '">' + icon("i-x", "icon-sm") + "</button>"
        : "";
      return { member: member, self: self, removeBtn: removeBtn, chips: chips, addRole: addRole };
    });
    var desktop =
      '<div class="table-wrap only-desktop"><table class="table"><caption class="sr-only">' + esc(t("membersTitle")) + "</caption><thead><tr><th scope=\"col\">" + esc(t("col.name")) + "</th><th scope=\"col\">" + esc(t("col.role")) + "</th><th scope=\"col\">" + esc(t("col.joined")) + '</th><th scope="col" class="r">' + esc(t("col.change")) + "</th></tr></thead><tbody>" +
      rows
        .map(function (row) {
          var member = row.member;
          return (
            "<tr><td><div class=\"person\"><span class=\"avatar lg " + avatarClass(member.user_id) + '" aria-hidden="true">' + esc(initials(member.display_name)) + '</span><div><div class="n">' + esc(member.display_name) + (row.self ? ' <span class="faint" style="font-weight:400">' + esc(t("you")) + "</span>" : "") + "</div>" +
            (seeEmail ? '<div class="e">' + esc(member.email || "") + "</div>" : "") +
            "</div></div></td><td><div class=\"role-cell\">" + roleBadge(member.role) + row.chips + row.addRole + '</div></td><td class="num muted">' + esc(formatWhen(member.joined_at)) + '</td><td class="r"><div class="row-actions" style="align-items:center;gap:8px">' + roleControl(member, "") + row.removeBtn + "</div></td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div>";
    var mobile =
      '<div class="table-wrap only-mobile"><div>' +
      rows
        .map(function (row) {
          var member = row.member;
          return (
            '<div class="member-mobile"><div class="person"><span class="avatar ' + avatarClass(member.user_id) + '" aria-hidden="true">' + esc(initials(member.display_name)) + '</span><div><div class="n">' + esc(member.display_name) + (row.self ? " " + esc(t("you")) : "") + "</div>" +
            (seeEmail && member.email ? '<div class="e">' + esc(member.email) + "</div>" : "") +
            "</div></div><div class=\"role-cell\" style=\"margin-top:8px\">" + roleBadge(member.role) + row.chips + row.addRole + "</div><div class=\"faint\" style=\"margin-top:6px;font-size:var(--fd-text-xs)\">" + esc(formatWhen(member.joined_at)) + "</div>" +
            '<div class="member-actions" style="margin-top:8px">' + roleControl(member, "-m") + row.removeBtn + "</div></div>"
          );
        })
        .join("") +
      "</div></div>";
    var others = state.members.filter(function (member) { return member.role !== "owner"; });
    var transfer = isOwner
      ? '<section class="card card-pad"><h2 class="card-title">' + esc(t("transferTitle")) + '</h2><p class="muted" style="font-size:var(--fd-text-sm);margin:6px 0 16px">' + esc(t("transferBody")) + "</p>" +
        (others.length
          ? '<div class="row" style="flex-wrap:nowrap"><label class="sr-only" for="transfer-user">' + esc(t("transferTitle")) + '</label><select class="select" id="transfer-user">' +
            others.map(function (member) {
              return '<option value="' + esc(member.user_id) + '">' + esc(member.display_name) + " (" + esc(t("role." + member.role)) + ")</option>";
            }).join("") +
            '</select><button class="btn btn-secondary" type="button" data-action="open-transfer">' + esc(t("transferGo")) + "</button></div>"
          : '<p class="muted">' + esc(t("transferEmpty")) + "</p>") +
        "</section>"
      : "";
    var leave = '<section class="card card-pad"><h2 class="card-title">' + esc(t("leaveTitle")) + '</h2><p class="muted" style="font-size:var(--fd-text-sm);margin:6px 0 16px">' + esc(isOwner ? t("leaveOwner") : t("leaveBody")) + '</p><button class="btn btn-secondary" type="button" data-action="leave"' + (isOwner ? " disabled" : "") + ">" + esc(t("leave")) + "</button></section>";
    var danger = isOwner
      ? '<section class="danger-zone" aria-labelledby="h-danger"><div class="row"><div><h2 class="card-title neg" id="h-danger">' + esc(t("danger")) + '</h2><p class="muted" style="font-size:var(--fd-text-sm);margin-top:4px">' + esc(t("dangerBody")) + '</p></div><button class="btn btn-danger" type="button" data-action="open-delete">' + icon("i-trash", "icon-sm") + " " + esc(t("delete")) + "</button></div></section>" +
        '<dialog class="modal" id="delete-modal" aria-labelledby="del-t"><div class="modal-head"><h2 id="del-t">' + esc(t("deleteTitle")) + '</h2></div><form data-form="delete"><div class="modal-body"><p class="muted">' + esc(t("deleteBody", { name: company.name })) + '</p><div class="field"><label for="confirm-name">' + esc(t("confirmName")) + '</label><input class="input" id="confirm-name" autocomplete="off"></div></div><div class="modal-foot"><button class="btn btn-secondary" type="button" data-action="close">' + esc(t("cancel")) + '</button><button class="btn btn-danger" id="confirm-delete" type="submit" disabled>' + esc(t("delete")) + "</button></div></form></dialog>" +
        '<dialog class="modal" id="rename-modal" aria-labelledby="ren-t"><div class="modal-head"><h2 id="ren-t">' + esc(t("renameTitle")) + '</h2></div><form data-form="rename"><div class="modal-body"><div class="field"><label for="rename-name">' + esc(t("companyName")) + '</label><input class="input" id="rename-name" value="' + esc(company.name) + '" required minlength="2" maxlength="80"></div></div><div class="modal-foot"><button class="btn btn-secondary" type="button" data-action="close">' + esc(t("cancel")) + '</button><button class="btn btn-primary" type="submit">' + esc(t("save")) + "</button></div></form></dialog>" +
        '<dialog class="modal" id="rotate-modal" aria-labelledby="rot-t"><div class="modal-head"><h2 id="rot-t">' + esc(t("rotateTitle")) + '</h2></div><div class="modal-body"><p class="muted">' + esc(t("rotateBody", { code: state.joinCode ? state.joinCode.code : "" })) + '</p></div><div class="modal-foot"><button class="btn btn-secondary" type="button" data-action="close">' + esc(t("cancel")) + '</button><button class="btn btn-primary" type="button" data-action="confirm-rotate">' + esc(t("rotate")) + "</button></div></dialog>"
      : "";
    return (
      '<div class="page-head"><div><div class="eyebrow">' + esc(t("people")) + "</div><h1>" + esc(t("peopleHead")) + '</h1><p class="sub">' + esc(company.name) + " · " + esc(memberLabel(company.member_count)) + "</p></div>" +
      (isOwner ? '<div class="page-actions"><button class="btn btn-secondary" type="button" data-action="open-rename">' + icon("i-pencil") + " " + esc(t("editName")) + "</button></div>" : "") +
      "</div><div class=\"stack-lg\">" + codeBlock +
      '<section aria-labelledby="h-mem"><div class="card-head"><h2 class="card-title" id="h-mem">' + esc(t("membersTitle")) + '</h2><span class="faint" style="font-size:var(--fd-text-sm)">' + esc(t("cap", { n: company.member_count })) + "</span></div>" +
      desktop + mobile + "</section>" + apiKeysCard() + "<div class=\"grid-2 even\">" + transfer + leave + "</div>" + danger + "</div>" + memberRolesModal()
    );
  }

  // API keys for AI agents (EDUW members). A key acts as you, only in this company,
  // only for everyday work. The key itself is shown once, right after it is made.
  function apiKeysCard() {
    var info = state.apiKeys;
    if (!info) return "";
    var head = '<section class="card card-pad" aria-labelledby="h-keys"><h2 class="card-title" id="h-keys">' + esc(t("keysTitle")) + '</h2><p class="muted" style="font-size:var(--fd-text-sm);margin:6px 0 14px">' + esc(t("keysLead")) + "</p>";
    if (!info.member) {
      return head + '<p style="margin-bottom:12px">' + esc(t("keysLocked")) + '</p><a class="btn btn-ai" href="' + esc(info.upgrade_url) + '">' + esc(t("keysCta")) + "</a></section>";
    }
    var fresh = state.newApiKey
      ? '<div class="notice" role="status" style="margin-bottom:14px;display:grid;gap:8px"><strong>' + esc(t("keysNewTitle")) + '</strong><span class="muted" style="font-size:var(--fd-text-sm)">' + esc(t("keysNewBody")) + '</span><code style="word-break:break-all;font-size:var(--fd-text-sm)">' + esc(state.newApiKey) + '</code><div><button class="btn btn-secondary btn-sm" type="button" data-action="copy" data-code="' + esc(state.newApiKey) + '"><span data-copy-label>' + esc(t("keysCopy")) + "</span></button></div></div>"
      : "";
    var rows = (info.keys || []).map(function (key) {
      var used = key.last_used_at ? t("keysUsed", { when: formatWhen(key.last_used_at) }) : t("keysNeverUsed");
      var who = key.mine ? "" : " · " + (key.owner_name || "");
      return '<div class="row" style="padding:10px 0;border-top:1px solid var(--fd-border);flex-wrap:nowrap"><div style="min-width:0"><strong>' + esc(key.name) + '</strong><div class="faint" style="font-size:var(--fd-text-xs)"><code>' + esc(key.preview) + "</code>" + esc(who) + " · " + esc(used) + '</div></div><button class="btn btn-ghost btn-sm" type="button" data-action="del-key" data-id="' + esc(key.id) + '" data-name="' + esc(key.name) + '">' + esc(t("keysDelete")) + "</button></div>";
    }).join("");
    var form = '<form data-form="api-key" class="row" style="gap:8px;flex-wrap:nowrap;margin-bottom:10px"><label class="sr-only" for="key-name">' + esc(t("keysName")) + '</label><input class="input" id="key-name" maxlength="60" required placeholder="' + esc(t("keysNamePh")) + '"><button class="btn btn-primary" type="submit">' + esc(t("keysCreate")) + "</button></form>";
    var how = '<details style="margin-top:12px"><summary class="muted" style="cursor:pointer">' + esc(t("keysHow")) + '</summary><p class="muted" style="font-size:var(--fd-text-sm);margin:8px 0">' + esc(t("keysHowBody")) + '</p><pre style="white-space:pre-wrap;word-break:break-all;font-size:var(--fd-text-xs);background:var(--fd-sunken, rgba(0,0,0,.04));padding:10px;border-radius:8px">curl https://firmadesk-api.knoel99-morcik.workers.dev/api/companies/' + esc(state.company.id) + '/tasks \\\n  -H "Authorization: Bearer fdk_…"</pre></details>';
    return head + fresh + form + (rows || '<p class="muted" style="font-size:var(--fd-text-sm)">' + esc(t("keysNone")) + "</p>") + how + "</section>";
  }

  function renderSettings() {
    var list = state.companies
      .map(function (company) {
        var leave = company.role === "owner"
          ? '<a class="btn btn-secondary btn-sm" href="#/companies/' + encodeURIComponent(company.id) + '/people">' + esc(t("transferGo")) + "</a>"
          : '<button class="btn btn-secondary btn-sm" type="button" data-action="leave-company" data-id="' + esc(company.id) + '" data-name="' + esc(company.name) + '">' + esc(t("leave")) + "</button>";
        return '<div class="row" style="padding:12px 0;border-top:1px solid var(--fd-border)"><div><strong>' + esc(company.name) + "</strong><div>" + roleBadge(company.role) + "</div></div>" + leave + "</div>";
      })
      .join("");
    return (
      '<div class="page-head"><div><div class="eyebrow">FirmaDesk</div><h1>' + esc(t("settingsTitle")) + '</h1><p class="sub">' + esc(t("settingsLead")) + "</p></div></div>" +
      '<div class="stack-lg" style="max-width:560px">' +
      '<form class="card card-pad" data-form="profile" style="display:grid;gap:16px"><h2 class="card-title">' + esc(t("displayName")) + "</h2>" +
      '<div id="form-error" class="notice error" role="alert" hidden></div>' +
      '<div class="field"><label for="settings-name">' + esc(t("displayName")) + '</label><input class="input" id="settings-name" value="' + esc(state.user.display_name) + '" required minlength="2" maxlength="40"></div>' +
      '<button class="btn btn-primary" type="submit">' + esc(t("save")) + "</button></form>" +
      '<form class="card card-pad" data-form="password" style="display:grid;gap:16px"><h2 class="card-title">' + esc(t("changePassword")) + "</h2>" +
      '<div class="field"><label for="current-password">' + esc(t("currentPassword")) + '</label><input class="input" id="current-password" type="password" autocomplete="current-password" required></div>' +
      '<div class="field"><label for="new-password">' + esc(t("newPassword")) + '</label><input class="input" id="new-password" type="password" autocomplete="new-password" required minlength="8" maxlength="200"></div>' +
      '<button class="btn btn-secondary" type="submit">' + esc(t("changePassword")) + "</button></form>" +
      '<section class="card card-pad"><h2 class="card-title">' + esc(t("memberships")) + "</h2>" +
      (list || '<p class="muted" style="margin-top:8px">' + esc(t("noMemberships")) + "</p>") +
      "</section>" +
      '<button class="btn btn-ghost" type="button" data-action="logout">' + icon("i-logout", "icon-sm") + " " + esc(t("logout")) + "</button></div>"
    );
  }

  function showError(message) {
    var box = document.getElementById("form-error");
    if (box) {
      box.hidden = false;
      box.textContent = message;
      return;
    }
    state.flash = message;
    state.flashKind = "error";
    render();
  }

  function openDialog(id) {
    var dialog = document.getElementById(id);
    if (dialog && dialog.showModal) dialog.showModal();
  }

  function closeDialogs() {
    document.querySelectorAll("dialog[open]").forEach(function (dialog) {
      dialog.close();
    });
  }

  function ask(title, body, yesLabel, pending) {
    state.pending = pending;
    document.getElementById("confirm-title").textContent = title;
    document.getElementById("confirm-body").textContent = body;
    var yes = document.getElementById("confirm-yes");
    yes.textContent = yesLabel;
    yes.className = pending.danger === false ? "btn btn-primary" : "btn btn-danger";
    openDialog("confirm-modal");
  }

  async function copyCode(code, button) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(code);
      else throw new Error("no clipboard");
    } catch (err) {
      var area = document.createElement("textarea");
      area.value = code;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.left = "-9999px";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    var label = button.querySelector("[data-copy-label]");
    if (!label) return;
    var previous = label.textContent;
    label.textContent = t("copied");
    setTimeout(function () {
      if (label.textContent === t("copied")) label.textContent = previous;
    }, 1600);
  }

  async function onSubmit(event) {
    var form = event.target.closest("form[data-form]");
    if (!form) return;
    event.preventDefault();
    var kind = form.getAttribute("data-form");
    var data = new FormData(form);
    try {
      if (kind === "create") {
        var made = await FirmaDeskApi.post("/api/companies", { name: data.get("name") });
        localStorage.setItem("firmadesk.currentCompany.v1", made.company.id);
        location.hash = "#/companies/" + encodeURIComponent(made.company.id);
      } else if (kind === "preview") {
        var code = String(data.get("code") || "");
        var preview = await FirmaDeskApi.post("/api/joins/preview", { code: code });
        state.preview = {
          company_name: preview.company_name,
          owner_display_name: preview.owner_display_name,
          member_count: preview.member_count,
          code: code,
        };
        state.flash = "";
        render();
      } else if (kind === "api-key") {
        var madeKey = await FirmaDeskApi.post("/api/companies/" + encodeURIComponent(state.company.id) + "/api-keys", { name: document.getElementById("key-name").value });
        state.apiKeys = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(state.company.id) + "/api-keys");
        state.newApiKey = madeKey.key;
        render();
      } else if (kind === "rename") {
        await FirmaDeskApi.patch("/api/companies/" + encodeURIComponent(state.company.id), { name: data.get("name") || document.getElementById("rename-name").value });
        queueFlash(t("saved"));
        await navigate();
      } else if (kind === "delete") {
        await FirmaDeskApi.del("/api/companies/" + encodeURIComponent(state.company.id), { confirm_name: document.getElementById("confirm-name").value });
        localStorage.removeItem("firmadesk.currentCompany.v1");
        location.hash = "#/home";
      } else if (kind === "profile") {
        var updated = await FirmaDeskApi.patch("/api/me", { display_name: document.getElementById("settings-name").value });
        state.user = updated.user;
        persistUser();
        state.flash = t("saved");
        state.flashKind = "info";
        render();
      } else if (kind === "entry") {
        var rawAmount = String(document.getElementById("entry-amount").value || "").replace(/[\s\u00a0\u202f]/g, "");
        if (!/^\d+$/.test(rawAmount)) {
          showError(t("err.invalid_amount"));
          return;
        }
        var chosen = document.querySelector('input[name="entry-type"]:checked');
        var payload = {
          type: chosen ? chosen.value : "expense",
          amount: Number(rawAmount),
          entry_date: document.getElementById("entry-date").value,
          category: document.getElementById("entry-category").value,
          note: document.getElementById("entry-note").value,
        };
        var companyId = state.company.id;
        if (state.editingTx) {
          await FirmaDeskApi.patch("/api/companies/" + encodeURIComponent(companyId) + "/transactions/" + encodeURIComponent(state.editingTx.id), payload);
        } else {
          await FirmaDeskApi.post("/api/companies/" + encodeURIComponent(companyId) + "/transactions", payload);
        }
        state.editingTx = null;
        queueFlash(t("saved"));
        await navigate();
      } else if (kind === "task") {
        var taskTitle = document.getElementById("task-title").value;
        var taskPayload = {
          title: taskTitle,
          description: document.getElementById("task-desc").value,
          assignee_id: document.getElementById("task-assignee").value || null,
          due_date: document.getElementById("task-due").value || null,
        };
        if (state.editingTask) {
          await FirmaDeskApi.patch("/api/companies/" + encodeURIComponent(state.company.id) + "/tasks/" + encodeURIComponent(state.editingTask.id), taskPayload);
        } else {
          await FirmaDeskApi.post("/api/companies/" + encodeURIComponent(state.company.id) + "/tasks", taskPayload);
        }
        state.editingTask = null;
        queueFlash(t("saved"));
        await navigate();
      } else if (kind === "team-chat") {
        await sendTeamChat();
      } else if (kind === "role-new" || kind === "role-edit") {
        var roleData = readRoleForm(form);
        var roleErr = form.querySelector(".form-error");
        if (roleErr) roleErr.hidden = true;
        try {
          if (kind === "role-new") {
            var made = await FirmaDeskApi.post("/api/companies/" + encodeURIComponent(state.company.id) + "/roles", roleData);
            state.openRole = made.role.id;
          } else {
            state.openRole = form.getAttribute("data-id");
            await FirmaDeskApi.patch("/api/companies/" + encodeURIComponent(state.company.id) + "/roles/" + encodeURIComponent(state.openRole), roleData);
          }
        } catch (roleFail) {
          if (roleFail.status === 401) return signedOut();
          if (roleErr) {
            roleErr.hidden = false;
            roleErr.textContent = errText(roleFail);
            return;
          }
          throw roleFail;
        }
        queueFlash(t("saved"));
        await navigate();
      } else if (kind === "member-roles") {
        var picked = Array.prototype.slice.call(form.querySelectorAll('input[name="member-role"]:checked')).map(function (el) { return el.value; });
        var targetId = state.rolesTarget;
        var targetMember = (state.members || []).filter(function (m) { return m.user_id === targetId; })[0];
        // Keep roles the caller may not change (they are disabled in the form).
        (targetMember && targetMember.custom_role_ids || []).forEach(function (id) {
          var r = roleById(id);
          if (r && !canGrantRole(r) && picked.indexOf(id) === -1) picked.push(id);
        });
        await FirmaDeskApi.put("/api/companies/" + encodeURIComponent(state.company.id) + "/members/" + encodeURIComponent(targetId) + "/roles", { role_ids: picked });
        state.rolesTarget = null;
        closeDialogs();
        queueFlash(t("saved"));
        await navigate();
      } else if (kind === "ai-entries") {
        var box = document.getElementById("ai-entry-text");
        var text = box ? box.value.trim() : "";
        if (!text) return;
        state.aiEntryText = text;
        state.aiEntryBusy = true;
        state.aiEntryError = "";
        state.aiEntry = null;
        render();
        try {
          state.aiEntry = await FirmaDeskApi.post("/api/companies/" + encodeURIComponent(state.company.id) + "/ai/entries", { content: text });
        } catch (aiErr) {
          if (aiErr.status === 401) return signedOut();
          state.aiEntryError = errText(aiErr);
        }
        state.aiEntryBusy = false;
        render();
        var again = document.getElementById("ai-entry-text");
        if (again) again.focus();
      } else if (kind === "advisor") {
        var asked = document.getElementById("ask");
        var content = asked ? asked.value : "";
        await FirmaDeskApi.post("/api/companies/" + encodeURIComponent(state.company.id) + "/ai/messages", { content: content });
        await loadAdvisor(state.company.id);
        render();
      } else if (kind === "password") {
        await FirmaDeskApi.patch("/api/me", {
          current_password: document.getElementById("current-password").value,
          password: document.getElementById("new-password").value,
        });
        form.reset();
        state.flash = t("saved");
        state.flashKind = "info";
        render();
      }
    } catch (err) {
      if (err.status === 401 && kind !== "signin" && kind !== "password") return signedOut();
      showError(errText(err));
    }
  }

  function acceptSession(payload) {
    state.user = payload.user;
    FirmaDeskAuth.save({
      token: payload.token,
      email: payload.user.email,
      display_name: payload.user.display_name,
      language: payload.user.language,
    });
    FirmaDeskI18n.set("en");
    state.signupLang = FirmaDeskI18n.lang();
  }

  function persistUser() {
    var session = FirmaDeskAuth.load();
    if (!session || !state.user) return;
    FirmaDeskAuth.save({
      token: session.token,
      email: state.user.email,
      display_name: state.user.display_name,
      language: state.user.language,
    });
  }

  async function setLanguage(next) {
    var kept = {};
    document.querySelectorAll("input").forEach(function (el) {
      if (el.id) kept[el.id] = el.value;
    });
    FirmaDeskI18n.set(next);
    state.signupLang = next;
    if (state.user) {
      try {
        var updated = await FirmaDeskApi.patch("/api/me", { language: next });
        state.user = updated.user;
        persistUser();
      } catch (err) {
        if (err.status === 401) return signedOut();
        state.flash = errText(err);
        state.flashKind = "error";
      }
    }
    render();
    Object.keys(kept).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.value = kept[id];
    });
  }

  async function onClick(event) {
    var eduwBtn = event.target.closest('[data-action="eduw"]');
    if (eduwBtn) {
      eduwBtn.disabled = true;
      try {
        await FirmaDeskAuth.eduwStart();
      } catch (err) {
        eduwBtn.disabled = false;
        showError(t("err.eduw_failed"));
      }
      return;
    }
    var signupLang = event.target.closest("[data-signup-lang]");
    if (signupLang) {
      state.signupLang = signupLang.getAttribute("data-signup-lang");
      document.querySelectorAll("[data-signup-lang]").forEach(function (btn) {
        btn.setAttribute("aria-pressed", btn.getAttribute("data-signup-lang") === state.signupLang ? "true" : "false");
      });
      return;
    }
    var langBtn = event.target.closest("[data-lang]");
    if (langBtn) {
      event.preventDefault();
      await setLanguage(langBtn.getAttribute("data-lang"));
      return;
    }
    var actionEl = event.target.closest("[data-action]");
    if (!actionEl) return;
    var action = actionEl.getAttribute("data-action");
    if (action === "close") {
      closeDialogs();
      return;
    }
    if (action === "switcher") openDialog("switch-modal");
    else if (action === "more") openDialog("more-modal");
    else if (action === "copy") await copyCode(actionEl.getAttribute("data-code"), actionEl);
    else if (action === "logout") await logout();
    else if (action === "open-rename") openDialog("rename-modal");
    else if (action === "del-key") {
      if (!window.confirm(t("keysDelAsk", { name: actionEl.getAttribute("data-name") }))) return;
      try {
        await FirmaDeskApi.del("/api/companies/" + encodeURIComponent(state.company.id) + "/api-keys/" + encodeURIComponent(actionEl.getAttribute("data-id")));
        state.apiKeys = await FirmaDeskApi.get("/api/companies/" + encodeURIComponent(state.company.id) + "/api-keys");
        state.newApiKey = null;
        render();
      } catch (err) {
        showError(errText(err));
      }
    }
    else if (action === "open-delete") openDialog("delete-modal");
    else if (action === "open-rotate") openDialog("rotate-modal");
    else if (action === "open-transfer") {
      var select = document.getElementById("transfer-user");
      if (!select || !select.value) return;
      var chosen = state.members.find(function (member) { return member.user_id === select.value; });
      ask(t("transferConfirmTitle"), t("transferConfirmBody", { name: chosen ? chosen.display_name : "" }), t("transferConfirm"), {
        type: "transfer",
        userId: select.value,
        danger: false,
      });
    } else if (action === "confirm-rotate") {
      closeDialogs();
      try {
        await FirmaDeskApi.post("/api/companies/" + encodeURIComponent(state.company.id) + "/join-code/rotate");
        state.flash = t("saved");
        state.flashKind = "info";
        await navigate();
      } catch (err) {
        showError(errText(err));
      }
    } else if (action === "confirm-join") {
      try {
        var typed = document.getElementById("join-code");
        var joinCode = typed ? typed.value : state.preview.code;
        var joined = await FirmaDeskApi.post("/api/joins", { code: joinCode });
        state.preview = null;
        localStorage.setItem("firmadesk.currentCompany.v1", joined.company.id);
        location.hash = "#/companies/" + encodeURIComponent(joined.company.id);
      } catch (err) {
        showError(errText(err));
      }
    } else if (action === "remove") {
      ask(t("removeTitle"), t("removeBody", { name: actionEl.getAttribute("data-name") }), t("remove"), {
        type: "remove",
        userId: actionEl.getAttribute("data-user"),
      });
    } else if (action === "leave" || action === "leave-company") {
      var id = action === "leave" ? state.company && state.company.id : actionEl.getAttribute("data-id");
      var name = action === "leave" ? state.company && state.company.name : actionEl.getAttribute("data-name");
      var role = action === "leave" ? state.company.role : (state.companies.find(function (c) { return c.id === id; }) || {}).role;
      if (role === "owner") {
        showError(t("leaveOwner"));
        return;
      }
      ask(t("leaveConfirmTitle"), t("leaveBody"), t("leave"), { type: "leave", id: id, name: name });
    }     else if (action === "confirm-yes") {
      await runPending();
    } else if (action === "money-range") {
      state.moneyRange = actionEl.getAttribute("data-range");
      state.moneyOffset = 0;
      if (state.moneyRange !== "custom") await reloadMoney();
      else render();
    } else if (action === "apply-custom") {
      state.moneyFrom = document.getElementById("money-from").value;
      state.moneyTo = document.getElementById("money-to").value;
      state.moneyOffset = 0;
      await reloadMoney();
    } else if (action === "money-type") {
      state.moneyType = actionEl.getAttribute("data-type") || "";
      state.moneyOffset = 0;
      await reloadMoney();
    } else if (action === "money-page") {
      if (actionEl.disabled) return;
      state.moneyOffset = Number(actionEl.getAttribute("data-offset")) || 0;
      await reloadMoney();
    } else if (action === "member-roles") {
      state.rolesTarget = actionEl.getAttribute("data-user");
      render();
      openDialog("member-roles-modal");
    } else if (action === "delete-role") {
      ask(t("roleDeleteTitle", { name: actionEl.getAttribute("data-name") || "" }), t("roleDeleteBody"), t("roleDelete"), { type: "delete-role", id: actionEl.getAttribute("data-id") });
    } else if (action === "ai-entry-drop") {
      if (state.aiEntry && state.aiEntry.entries) {
        state.aiEntry.entries.splice(Number(actionEl.getAttribute("data-index")) || 0, 1);
        if (!state.aiEntry.entries.length) state.aiEntry = null;
      }
      render();
    } else if (action === "ai-entry-cancel") {
      state.aiEntry = null;
      state.aiEntryError = "";
      render();
    } else if (action === "ai-entry-save") {
      await saveAiEntries();
    } else if (action === "open-entry") {
      state.editingTx = null;
      render();
      openDialog("entry-modal");
    } else if (action === "edit-entry") {
      var id = actionEl.getAttribute("data-id");
      var found = ((state.ledger && state.ledger.transactions) || []).concat((state.analytics && state.analytics.recent) || []).find(function (tx) {
        return tx.id === id;
      });
      if (!found) return;
      state.editingTx = found;
      render();
      openDialog("entry-modal");
    } else if (action === "delete-entry") {
      ask(t("deleteEntryTitle"), t("deleteEntryBody"), t("deleteEntry"), { type: "delete-entry", id: actionEl.getAttribute("data-id") });
    } else if (action === "open-task") {
      state.editingTask = null;
      render();
      setTimeout(function () { openDialog("task-modal"); }, 0);
    } else if (action === "edit-task") {
      var taskId = actionEl.getAttribute("data-id");
      state.editingTask = (state.tasks || []).find(function (task) { return task.id === taskId; }) || null;
      if (!state.editingTask) return;
      render();
      setTimeout(function () { openDialog("task-modal"); }, 0);
    } else if (action === "delete-task") {
      ask(t("deleteTaskTitle"), t("deleteTaskBody"), t("deleteTask"), { type: "delete-task", id: actionEl.getAttribute("data-id") });
    } else if (action === "task-filter") {
      state.taskFilter = actionEl.getAttribute("data-filter") || "all";
      render();
    } else if (action === "show-done") {
      state.doneOpen = true;
      render();
    } else if (action === "ai-chip") {
      var ask = document.getElementById("ask");
      if (!ask) return;
      ask.value = actionEl.getAttribute("data-text") || "";
      ask.focus();
    } else if (action === "ai-clear") {
      try {
        await FirmaDeskApi.del("/api/companies/" + encodeURIComponent(state.company.id) + "/ai/messages");
        await loadAdvisor(state.company.id);
        render();
      } catch (err) {
        if (err.status === 401) return signedOut();
        showError(errText(err));
      }
    } else if (action === "task-status") {
      var next = actionEl.getAttribute("data-status");
      var currentId = actionEl.getAttribute("data-id");
      var current = (state.tasks || []).find(function (task) { return task.id === currentId; });
      if (!current || current.status === next) return;
      try {
        await FirmaDeskApi.patch("/api/companies/" + encodeURIComponent(state.company.id) + "/tasks/" + encodeURIComponent(currentId), { status: next });
        await loadTasks(state.company.id);
        render();
      } catch (err) {
        if (err.status === 401) return signedOut();
        state.flash = errText(err);
        state.flashKind = "error";
        render();
      }
    }
  }

  async function runPending() {
    var pending = state.pending;
    if (!pending) return;
    closeDialogs();
    try {
      if (pending.type === "remove") {
        await FirmaDeskApi.del("/api/companies/" + encodeURIComponent(state.company.id) + "/members/" + encodeURIComponent(pending.userId));
      } else if (pending.type === "leave") {
        await FirmaDeskApi.del("/api/companies/" + encodeURIComponent(pending.id) + "/members/" + encodeURIComponent(state.user.id));
        if (localStorage.getItem("firmadesk.currentCompany.v1") === pending.id) localStorage.removeItem("firmadesk.currentCompany.v1");
        location.hash = "#/home";
        return;
      } else if (pending.type === "delete-entry") {
        await FirmaDeskApi.del("/api/companies/" + encodeURIComponent(state.company.id) + "/transactions/" + encodeURIComponent(pending.id));
      } else if (pending.type === "delete-task") {
        await FirmaDeskApi.del("/api/companies/" + encodeURIComponent(state.company.id) + "/tasks/" + encodeURIComponent(pending.id));
        state.editingTask = null;
      } else if (pending.type === "delete-role") {
        await FirmaDeskApi.del("/api/companies/" + encodeURIComponent(state.company.id) + "/roles/" + encodeURIComponent(pending.id));
        state.openRole = null;
      } else if (pending.type === "transfer") {
        await FirmaDeskApi.post("/api/companies/" + encodeURIComponent(state.company.id) + "/transfer", { new_owner_user_id: pending.userId });
      }
      queueFlash(t("saved"));
      await navigate();
    } catch (err) {
      if (err.status === 401) return signedOut();
      showError(errText(err));
    }
  }

  async function reloadMoney() {
    try {
      await loadMoney(state.company.id);
      render();
    } catch (err) {
      if (err.status === 401) return signedOut();
      showError(errText(err));
    }
  }

  async function onChange(event) {
    var category = event.target.closest("select[data-action='money-category']");
    if (category) {
      state.moneyCategory = category.value;
      state.moneyOffset = 0;
      await reloadMoney();
      return;
    }
    var select = event.target.closest("select[data-action='role']");
    if (!select || !state.company) return;
    try {
      await FirmaDeskApi.patch(
        "/api/companies/" + encodeURIComponent(state.company.id) + "/members/" + encodeURIComponent(select.getAttribute("data-user")),
        { role: select.value },
      );
      queueFlash(t("saved"));
      await navigate();
    } catch (err) {
      showError(errText(err));
      await navigate();
    }
  }

  function onInput(event) {
    if (event.target && event.target.id === "confirm-name") {
      var button = document.getElementById("confirm-delete");
      if (button && state.company) button.disabled = event.target.value !== state.company.name;
    }
  }

  async function logout() {
    var session = FirmaDeskAuth.load();
    try {
      if (session) await FirmaDeskApi.post("/api/logout");
    } catch (err) {
      /* local sign-out still proceeds */
    }
    signedOut();
  }

  document.addEventListener("click", function (event) {
    onClick(event);
  });
  document.addEventListener("dragstart", function (event) {
    var card = event.target.closest(".task[draggable='true']");
    if (!card || !event.dataTransfer) return;
    event.dataTransfer.setData("text/plain", card.getAttribute("data-id") || "");
    event.dataTransfer.effectAllowed = "move";
  });
  document.addEventListener("dragover", function (event) {
    var lane = event.target.closest("[data-drop]");
    if (!lane) return;
    event.preventDefault();
    document.querySelectorAll(".lane.dragover").forEach(function (el) {
      if (el !== lane) el.classList.remove("dragover");
    });
    lane.classList.add("dragover");
  });
  document.addEventListener("dragend", function () {
    document.querySelectorAll(".lane.dragover").forEach(function (el) { el.classList.remove("dragover"); });
  });
  document.addEventListener("drop", function (event) {
    var lane = event.target.closest("[data-drop]");
    if (!lane || !event.dataTransfer) return;
    event.preventDefault();
    document.querySelectorAll(".lane.dragover").forEach(function (el) { el.classList.remove("dragover"); });
    var id = event.dataTransfer.getData("text/plain");
    var status = lane.getAttribute("data-drop");
    var task = (state.tasks || []).find(function (item) { return item.id === id; });
    if (!task || task.status === status || !canChangeTask(task)) return;
    FirmaDeskApi.patch("/api/companies/" + encodeURIComponent(state.company.id) + "/tasks/" + encodeURIComponent(id), { status: status })
      .then(function () { return loadTasks(state.company.id); })
      .then(function () { render(); })
      .catch(function (err) {
        if (err.status === 401) return signedOut();
        state.flash = errText(err);
        state.flashKind = "error";
        render();
      });
  });
  document.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    if (!event.target || event.target.id !== "chat-text") return;
    event.preventDefault();
    sendTeamChat();
  });

  document.addEventListener("submit", function (event) {
    onSubmit(event);
  });
  document.addEventListener("change", function (event) {
    var toggle = event.target.closest("input[data-action='ai-toggle']");
    if (toggle && state.company) {
      FirmaDeskApi.patch("/api/companies/" + encodeURIComponent(state.company.id), { ai_enabled: toggle.checked })
        .then(function () { return loadAdvisor(state.company.id); })
        .then(function () { render(); })
        .catch(function (err) {
          if (err.status === 401) return signedOut();
          state.flash = errText(err);
          state.flashKind = "error";
          render();
        });
      return;
    }
    onChange(event);
  });
  document.addEventListener("input", function (event) {
    onInput(event);
  });
  window.addEventListener("hashchange", function () {
    navigate();
  });

  async function boot() {
    FirmaDeskI18n.init();
    state.signupLang = FirmaDeskI18n.lang();
    var back = FirmaDeskAuth.eduwReturn();
    if (back === "bad") {
      state.flash = t("err.eduw_failed");
      state.flashKind = "error";
    } else if (back) {
      try {
        acceptSession(await FirmaDeskApi.post("/api/eduw-login", back));
        location.hash = "#/home";
      } catch (err) {
        state.flash = errText(err);
        state.flashKind = "error";
      }
    }
    var session = FirmaDeskAuth.load();
    if (session) {
      try {
        var me = await FirmaDeskApi.get("/api/me");
        state.user = me.user;
        FirmaDeskI18n.set("en");
        state.signupLang = FirmaDeskI18n.lang();
        persistUser();
      } catch (err) {
        if (err.status === 401) FirmaDeskAuth.clear();
        else {
          state.flash = errText(err);
          state.flashKind = "error";
        }
      }
    }
    if (!location.hash || (state.user && /^#\/sign(in|up)$/.test(location.hash))) location.hash = state.user ? "#/home" : "#/signin";
    else await navigate();
  }

  boot();
})();

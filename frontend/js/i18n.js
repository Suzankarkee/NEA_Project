// Bilingual (English / Nepali) UI translation & toggle module for NEA Foreign Visit Portal.
// Persists selection in localStorage ("nea_lang") and safely skips PDF export offscreen hosts.

(function (window, document) {
  "use strict";

  var STORAGE_KEY = "nea_lang";
  var currentLang = "en";
  try {
    var saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "ne" || saved === "en") {
      currentLang = saved;
    }
  } catch (e) {
    // Ignore storage errors
  }

  // Exact English -> Nepali dictionary for UI labels, headings, menus, buttons, and table headers.
  var EN_TO_NE = {
    // Portal & Branding
    "NEA Portal": "नेविप्रा पोर्टल",
    "Foreign Visit System": "विदेश भ्रमण प्रणाली",
    "Nepal Electricity Authority": "नेपाल विद्युत प्राधिकरण",
    "Foreign Visit Management System": "विदेश भ्रमण व्यवस्थापन प्रणाली",
    "NEA Foreign Visit Portal": "नेविप्रा विदेश भ्रमण पोर्टल",
    "NEA Foreign Visit Portal - Admin Dashboard": "नेविप्रा विदेश भ्रमण पोर्टल - प्रशासन ड्यासबोर्ड",
    "NEA Foreign Visit Portal - Directorate Dashboard": "नेविप्रा विदेश भ्रमण पोर्टल - निर्देशनालय ड्यासबोर्ड",
    "NEA Foreign Visit Portal - Directorate Management": "नेविप्रा विदेश भ्रमण पोर्टल - निर्देशनालय व्यवस्थापन",
    "NEA Foreign Visit Portal - Create Directorate Account": "नेविप्रा विदेश भ्रमण पोर्टल - निर्देशनालय खाता सिर्जना",
    "NEA Foreign Visit Portal - Employee Management": "नेविप्रा विदेश भ्रमण पोर्टल - कर्मचारी व्यवस्थापन",
    "NEA Foreign Visit Portal - Foreign Visit Record": "नेविप्रा विदेश भ्रमण पोर्टल - विदेश भ्रमण अभिलेख",
    "NEA Foreign Visit Portal - Employee BI": "नेविप्रा विदेश भ्रमण पोर्टल - कर्मचारी बीआई",
    "NEA Foreign Visit Portal - Insights & Reporting": "नेविप्रा विदेश भ्रमण पोर्टल - विश्लेषण तथा प्रतिवेदन",
    "NEA Foreign Visit Portal - Activity Logs": "नेविप्रा विदेश भ्रमण पोर्टल - गतिविधि लग",
    "NEA Foreign Visit Portal - My Organization": "नेविप्रा विदेश भ्रमण पोर्टल - मेरो संगठन",

    // Sidebar Navigation & Auth
    "Dashboard": "ड्यासबोर्ड",
    "Admin Dashboard": "प्रशासन ड्यासबोर्ड",
    "Organization Management": "संगठन व्यवस्थापन",
    "Admin Only • 4-Level NEA Hierarchy": "प्रशासन मात्र • ४-तहको नेविप्रा संरचना",
    "Directorates": "निर्देशनालयहरू",
    "Deactivate": "निष्क्रिय गर्नुहोस्",
    "Activate": "सक्रिय गर्नुहोस्",
    "Deactivated": "निष्क्रिय",
    "User Management": "प्रयोगकर्ता व्यवस्थापन",
    "Profile & Settings": "प्रोफाइल र सेटिङहरू",
    "My Organization": "मेरो संगठन",
    "Directorate Accounts": "निर्देशनालय खाताहरू",
    "Create Directorate": "निर्देशनालय सिर्जना",
    "Employees": "कर्मचारीहरू",
    "Foreign Visits": "विदेश भ्रमण",
    "Employee BI": "कर्मचारी बीआई",
    "Insights & Reports": "विश्लेषण तथा प्रतिवेदन",
    "Reports & Analytics": "प्रतिवेदन तथा विश्लेषण",
    "Reports": "प्रतिवेदनहरू",
    "Activity Logs": "गतिविधि लग",
    "Settings": "सेटिङहरू",
    "Profile / Settings": "प्रोफाइल / सेटिङहरू",
    "Go to dashboard": "ड्यासबोर्डमा जानुहोस्",
    "Log Out": "लगआउट",
    "Do you want to log out?": "के तपाईं लगआउट गर्न चाहनुहुन्छ?",
    "Directorate Dashboard": "निर्देशनालय ड्यासबोर्ड",
    "Office Employees": "कार्यालय कर्मचारीहरू",
    "Office Insights & Reports": "कार्यालय विश्लेषण तथा प्रतिवेदन",
    "Change Password": "पासवर्ड परिवर्तन",
    "Logout": "लगआउट",
    "Login As": "लगइन भूमिका",
    "Username": "प्रयोगकर्ता नाम",
    "Password": "पासवर्ड",
    "Sign In": "लगइन गर्नुहोस्",
    "Enter username": "प्रयोगकर्ता नाम लेख्नुहोस्",
    "Enter password": "पासवर्ड लेख्नुहोस्",
    "Clear Local Data": "स्थानीय डेटा हटाउनुहोस्",

    // Page Headings & Pills
    "Insights & Reporting": "विश्लेषण तथा प्रतिवेदन",
    "Employee Management": "कर्मचारी व्यवस्थापन",
    "Foreign Visit Record": "विदेश भ्रमण अभिलेख",
    "Employee-wise Business Intelligence": "कर्मचारी अनुसारको व्यावसायिक विश्लेषण (BI)",
    "Directorate Account Management": "निर्देशनालय खाता व्यवस्थापन",
    "Create Directorate Account": "निर्देशनालय खाता सिर्जना",
    "System Activity Logs": "प्रणाली गतिविधि लग",
    "Admin Only • Account Control": "प्रशासन मात्र • खाता नियन्त्रण",
    "Admin Only • Provisioning": "प्रशासन मात्र • खाता व्यवस्था",
    "Admin Only • Audit Trail": "प्रशासन मात्र • अडिट अभिलेख",

    // Insights & Reporting 3-Menu Tabs
    "Executive Insights": "कार्यकारी सारांश",
    "Tabular Data": "तालिका डेटा",
    "Graph": "ग्राफ",

    // Report Filters & Export
    "Report Filters & Export": "प्रतिवेदन फिल्टर र निर्यात",
    "Export PDF": "PDF निर्यात",
    "Export Excel (.xls)": "Excel (.xls) निर्यात",
    "Export CSV": "CSV निर्यात",
    "Print / Save PDF": "प्रिन्ट / PDF सेभ",
    "Common Filters": "सामान्य फिल्टरहरू",
    "More Report Filters": "थप प्रतिवेदन फिल्टरहरू",
    "More Filters": "थप फिल्टरहरू",
    "Reset Filters": "फिल्टर रिसेट",
    "No filters applied": "कुनै फिल्टर लागू गरिएको छैन",
    "All data": "सबै डेटा",
    "Nepali Fiscal Year": "नेपाली आर्थिक वर्ष",
    "Nepali Fiscal Year (आर्थिक वर्ष)": "नेपाली आर्थिक वर्ष",
    "All Fiscal Years": "सबै आर्थिक वर्षहरू",
    "All Nepali Fiscal Years": "सबै नेपाली आर्थिक वर्षहरू",
    "Departure From": "प्रस्थान मितिदेखि",
    "Return To": "फिर्ता मितिसम्म",
    "Filter Calendar": "फिल्टर पात्रो",
    "Date Input Calendar": "मिति प्रविष्टि पात्रो",
    "Employee": "कर्मचारी",
    "Type employee name or EID...": "कर्मचारीको नाम वा EID टाइप गर्नुहोस्...",
    "Destination Country": "गन्तव्य देश",
    "All Countries": "सबै देशहरू",
    "Duration Condition": "अवधि अवस्था",
    "All Durations": "सबै अवधिहरू",
    "Directorate": "निर्देशनालय",
    "All Directorates": "सबै निर्देशनालयहरू",
    "Sending Office": "पठाउने कार्यालय",
    "All Sending Offices": "सबै पठाउने कार्यालयहरू",
    "Working Office": "कार्यरत कार्यालय",
    "All Working Offices": "सबै कार्यरत कार्यालयहरू",
    "Agency / Sponsor": "निकाय / प्रायोजक",
    "All Agencies": "सबै निकायहरू",
    "TA / DA Category": "TA / DA वर्ग",
    "All TA/DA Categories": "सबै TA/DA वर्गहरू",
    "TA Provider": "TA प्रदायक",
    "All TA Providers": "सबै TA प्रदायकहरू",
    "DA Provider": "DA प्रदायक",
    "All DA Providers": "सबै DA प्रदायकहरू",

    // Insights KPIs & Cards
    "Auto-generated narrative from the currently filtered dataset.": "हाल फिल्टर गरिएको डेटाबाट स्वतः तयार पारिएको सारांश।",
    "Filtered Visits": "फिल्टर गरिएका भ्रमणहरू",
    "Matching current filters": "हालको फिल्टरसँग मिल्ने",
    "Employees Travelled": "भ्रमण गरेका कर्मचारी",
    "Distinct travellers": "फरक-फरक यात्रीहरू",
    "Countries Visited": "भ्रमण गरिएका देशहरू",
    "Distinct destinations": "फरक-फरक गन्तव्यहरू",
    "Total Days Abroad": "विदेशमा जम्मा दिन",
    "Sum of recorded durations": "अभिलेखित अवधिको कुल योग",
    "Avg Duration": "औसत अवधि",
    "Repeat Travellers": "दोहोरिएका यात्रीहरू",
    "Employees with 2+ visits": "२ वा सोभन्दा बढी भ्रमण गरेका कर्मचारी",
    "Upcoming / Ongoing": "आगामी / चालु",
    "Scheduled or in progress": "निर्धारित वा चालु अवस्थामा",
    "Completed Visits": "सम्पन्न भ्रमणहरू",
    "Returned visits": "फर्किसकेका भ्रमणहरू",

    // Insights Charts & Tables
    "Nepali Fiscal-Month Seasonality": "नेपाली आर्थिक-महिना अनुसारको प्रवृत्ति",
    "Visits by Bikram Sambat month in fiscal order (Shrawan → Asar).": "आर्थिक वर्षको क्रममा (श्रावण → आषाढ) विक्रम संवत् महिना अनुसारका भ्रमणहरू।",
    "Duration Distribution": "अवधि वितरण",
    "Trip-length buckets based on recorded duration.": "अभिलेखित अवधिका आधारमा भ्रमण लम्बाइ विभाजन।",
    "Monthly Visit Trends": "मासिक भ्रमण प्रवृत्ति",
    "Monthly Foreign Visit Trends": "मासिक विदेश भ्रमण प्रवृत्ति",
    "Gregorian departure month trend.": "अंग्रेजी (AD) प्रस्थान महिना अनुसारको प्रवृत्ति।",
    "Fiscal-Year Visit Comparison": "आर्थिक वर्ष अनुसार भ्रमण तुलना",
    "Yearly Foreign Visit Comparison": "वार्षिक विदेश भ्रमण तुलना",
    "Visits per Nepali fiscal year.": "प्रत्येक नेपाली आर्थिक वर्ष अनुसारका भ्रमणहरू।",
    "Country-wise Analysis": "देश अनुसार विश्लेषण",
    "Top destinations by visit volume.": "भ्रमण संख्याका आधारमा प्रमुख गन्तव्यहरू।",
    "Directorate-wise Comparison": "निर्देशनालय अनुसार तुलना",
    "Visits by owning directorate.": "सम्बन्धित निर्देशनालय अनुसारका भ्रमणहरू।",
    "Country-wise Visit Summary": "देश अनुसार भ्रमण सारांश",
    "Destinations ranked by visits, travellers, total days, and average trip length.": "भ्रमण, यात्री, कुल दिन र औसत अवधिका आधारमा गन्तव्य सूची।",
    "Fiscal-Year Summary": "आर्थिक वर्ष सारांश",
    "Year-over-year visits, employees, days, and growth. Current in-progress FY is marked Partial.": "वर्षगत भ्रमण, कर्मचारी, दिन र वृद्धिदर। चालु आर्थिक वर्ष आंशिक (Partial) भनी देखाइएको छ।",
    "TA / DA Category Distribution": "TA / DA वर्ग वितरण",
    "Visit Type Breakdown": "भ्रमण प्रकार विवरण",
    "TA Provider Sponsorship": "TA प्रदायक प्रायोजन",
    "DA Provider Sponsorship": "DA प्रदायक प्रायोजन",
    "Employee Visit Frequency": "कर्मचारी भ्रमण आवृत्ति",
    "Visit Status Breakdown": "भ्रमण स्थिति विवरण",
    "Sending Arrangement Breakdown": "पठाउने व्यवस्था विवरण",
    "Department-wise Visits": "विभाग अनुसार भ्रमण",
    "Working Office-wise Visits": "कार्यरत कार्यालय अनुसार भ्रमण",
    "Sending Office-wise Visits": "पठाउने कार्यालय अनुसार भ्रमण",
    "Top Sponsor Agencies": "प्रमुख प्रायोजक निकायहरू",
    "Agencies ranked by visits and total days.": "भ्रमण र कुल दिनका आधारमा निकायहरूको सूची।",
    "Employee-wise Visit Summary": "कर्मचारी अनुसार भ्रमण सारांश",
    "Travellers with employee ID, directorate, total visits, countries visited, and total days abroad.": "कर्मचारी संकेत नं., निर्देशनालय, कुल भ्रमण, भ्रमण गरेका देश र कुल दिन सहितको विवरण।",
    "Directorate-wise Visit Summary": "निर्देशनालय अनुसार भ्रमण सारांश",
    "Benchmark directorates by employees travelled, foreign visits, total days, and most visited country.": "भ्रमण गरेका कर्मचारी, विदेश भ्रमण, कुल दिन र प्रमुख गन्तव्य देश अनुसार निर्देशनालय तुलना।",
    "Upcoming & Ongoing Visit Analysis": "आगामी र चालु भ्रमण विश्लेषण",
    "Scheduled departures and visits currently in progress.": "निर्धारित प्रस्थान र हाल चालु रहेका भ्रमणहरू।",
    "Foreign Visit Log (Who Visited When)": "विदेश भ्रमण लग (को कहिले गयो)",
    "Chronological record of employees, destinations, travel dates, and Nepali Fiscal Year.": "कर्मचारी, गन्तव्य, भ्रमण मिति र नेपाली आर्थिक वर्ष सहितको कालानुक्रमिक अभिलेख।",
    "Quick search name, EID, country, purpose...": "नाम, EID, देश, उद्देश्य खोज्नुहोस्...",

    // Table Headers
    "S.N.": "क्र.सं.",
    "Employee (Who)": "कर्मचारी (को)",
    "Nepali FY": "नेपाली आ.व.",
    "Destination": "गन्तव्य",
    "Visit Dates (When)": "भ्रमण मिति (कहिले)",
    "Duration": "अवधि",
    "Duration (Days)": "अवधि (दिन)",
    "Purpose & Sponsor": "उद्देश्य र प्रायोजक",
    "TA / DA": "TA / DA",
    "Status": "स्थिति",
    "Action": "कार्य",
    "Actions": "कार्यहरू",
    "Employee ID (EID)": "कर्मचारी संकेत नं. (EID)",
    "EID": "संकेत नं.",
    "Full Name": "पूरा नाम",
    "Employee Name": "कर्मचारीको नाम",
    "Designation": "पद",
    "PAN No": "प्यान नं.",
    "Assigned Directorate": "तोकिएको निर्देशनालय",
    "Created Date": "सिर्जना मिति",
    "Country": "देश",
    "Visit Type": "भ्रमण प्रकार",
    "Agency": "निकाय",
    "Sponsor Agency": "प्रायोजक निकाय",
    "Dates (Dep - Ret)": "मिति (प्रस्थान - फिर्ता)",
    "Dates & Duration": "मिति र अवधि",
    "Purpose & Details": "उद्देश्य र विवरण",
    "TA / DA Given By": "TA / DA प्रदायक",
    "Documents": "कागजातहरू",
    "Timestamp": "समय",
    "User": "प्रयोगकर्ता",
    "Role": "भूमिका",
    "Description": "विवरण",
    "Directorate / Office": "निर्देशनालय / कार्यालय",
    "Office Code": "कार्यालय कोड",
    "Assigned Records": "तोकिएका अभिलेख",
    "Visits": "भ्रमणहरू",
    "Fiscal Year": "आर्थिक वर्ष",
    "Name & Designation": "नाम र पद",
    "Visiting Date": "भ्रमण मिति",

    // Dashboard & Common Actions
    "Quick Actions": "द्रुत कार्यहरू",
    "Office Actions": "कार्यालय कार्यहरू",
    "+ Manage Employees": "+ कर्मचारी व्यवस्थापन",
    "+ Record Foreign Visit": "+ विदेश भ्रमण अभिलेख",
    "Insights & Exports": "विश्लेषण र निर्यात",
    "+ Record Office Foreign Visit": "+ कार्यालय विदेश भ्रमण अभिलेख",
    "View Office Employees": "कार्यालय कर्मचारीहरू हेर्नुहोस्",
    "Office Reports & Export": "कार्यालय प्रतिवेदन र निर्यात",
    "Filter dashboard by fiscal year": "आर्थिक वर्ष अनुसार ड्यासबोर्ड फिल्टर गर्नुहोस्",
    "Filters KPIs, charts, upcoming visits and recent visits.": "KPI, चार्ट, आगामी भ्रमण र हालैका भ्रमणहरू फिल्टर गर्दछ।",
    "Total Employees": "कुल कर्मचारीहरू",
    "Registered across NEA": "नेविप्रा भरि दर्ता भएका",
    "Total Foreign Visits": "कुल विदेश भ्रमणहरू",
    "All recorded visits": "अभिलेख गरिएका सबै भ्रमणहरू",
    "Total Directorates": "कुल निर्देशनालयहरू",
    "Upcoming Visits": "आगामी भ्रमणहरू",
    "Ongoing Visits": "चालु भ्रमणहरू",
    "Returned / concluded": "फर्किएका / सम्पन्न",
    "Office Foreign Visits": "कार्यालय विदेश भ्रमणहरू",
    "Assigned Directorate only": "तोकिएको निर्देशनालय मात्र",
    "Employees in your office": "तपाईंको कार्यालयका कर्मचारीहरू",
    "Scheduled departures": "निर्धारित प्रस्थानहरू",
    "Currently abroad": "हाल विदेशमा रहेका",
    "Concluded visits": "सम्पन्न भ्रमणहरू",
    "TA / DA Providers": "TA / DA प्रदायकहरू",
    "Visits with TA / DA provider": "TA / DA प्रदायक सहितका भ्रमणहरू",
    "View All": "सबै हेर्नुहोस्",
    "Full Audit Log": "पूर्ण अडिट लग",
    "Manage Records": "अभिलेख व्यवस्थापन",
    "Manage Visits": "भ्रमण व्यवस्थापन",
    "View All Office Records": "सबै कार्यालय अभिलेख हेर्नुहोस्",
    "Search by EID, employee, country, or office...": "EID, कर्मचारी, देश वा कार्यालयद्वारा खोज्नुहोस्...",
    "Search by EID, employee, or country...": "EID, कर्मचारी वा देशद्वारा खोज्नुहोस्...",
    "Filter by visit status": "भ्रमण स्थिति अनुसार फिल्टर गर्नुहोस्",
    "All Statuses": "सबै स्थितिहरू",
    "Upcoming": "आगामी",
    "Ongoing": "चालु",
    "Completed": "सम्पन्न",
    "No foreign visits found": "कुनै विदेश भ्रमण फेला परेन",
    "Try adjusting your search or filter, or add a new visit record.": "खोज वा फिल्टर परिवर्तन गर्नुहोस्, वा नयाँ भ्रमण अभिलेख थप्नुहोस्।",
    "No upcoming or ongoing visits": "कुनै आगामी वा चालु भ्रमण छैन",
    "All recorded visits are completed.": "अभिलेख गरिएका सबै भ्रमणहरू सम्पन्न भइसकेका छन्।",
    "No recent activity": "हालैका कुनै गतिविधि छैनन्",
    "Actions performed in the portal will appear here.": "पोर्टलमा गरिएका कार्यहरू यहाँ देखिनेछन्।",
    "No analytics data": "कुनै विश्लेषण डेटा छैन",
    "No records match the current scope or filter.": "हालको दायरा वा फिल्टरसँग मिल्ने अभिलेख फेला परेन।",
    "Time": "समय",
    "Dates": "मिति",
    "Nomination Letter": "मनोनयन पत्र",
    "Departure Approval Letter": "प्रस्थान स्वीकृति पत्र",
    "Unknown": "अज्ञात",
    "NEA": "नेविप्रा",
    "Agency": "निकाय",
    "None (Self-sponsored)": "कुनै होइन (स्व-प्रायोजित)",
    "Not specified": "उल्लेख नभएको",
    "Category 1 (TA: NEA, DA: NEA)": "वर्ग १ (TA: नेविप्रा, DA: नेविप्रा)",
    "Category 2 (TA: Agency, DA: NEA)": "वर्ग २ (TA: निकाय, DA: नेविप्रा)",
    "Category 3 (TA: Agency, DA: Agency)": "वर्ग ३ (TA: निकाय, DA: निकाय)",
    "Category 4 (TA: Self, DA: NEA)": "वर्ग ४ (TA: स्वयम्, DA: नेविप्रा)",
    "Category 5 (TA: NEA, DA: Self)": "वर्ग ५ (TA: नेविप्रा, DA: स्वयम्)",
    "Category 6 (TA: Self, DA: Self)": "वर्ग ६ (TA: स्वयम्, DA: स्वयम्)",
    "Unclassified / Legacy": "अवर्गीकृत / पुरानो",
    "Directorate Structure": "निर्देशनालय संरचना",
    "Organization Structure": "संगठन संरचना",
    "Departments / Provinces": "विभाग / प्रदेशहरू",
    "Branches / Offices": "शाखा / कार्यालयहरू",
    "Sub Branches": "उप-शाखाहरू",
    "All Units": "सबै एकाइहरू",
    "+ Add Department": "+ विभाग थप्नुहोस्",
    "+ Add Branch / Office": "+ शाखा / कार्यालय थप्नुहोस्",
    "+ Add Sub Branch": "+ उप-शाखा थप्नुहोस्",
    "Level": "तह",
    "Unit Name": "एकाइको नाम",
    "Parent Unit": "मूल एकाइ",
    "Email": "इमेल",
    "Code": "कोड",
    "Inactive": "निष्क्रिय",
    "Active": "सक्रिय",
    "Edit": "सम्पादन",
    "Delete": "हटाउनुहोस्",
    "Create": "सिर्जना गर्नुहोस्",
    "No organizational units found.": "कुनै संगठन एकाइ फेला परेन।",
    "Edit Organizational Unit": "संगठन एकाइ सम्पादन",
    "Official Email": "आधिकारिक इमेल",
    "Code (Optional)": "कोड (ऐच्छिक)",
    "Unit Type": "एकाइ प्रकार",
    "Department": "विभाग",
    "Provincial / Division Office": "प्रादेशिक / डिभिजन कार्यालय",
    "Division": "डिभिजन",
    "Section": "शाखा / सेक्सन",
    "Search departments, branches, sub branches, email, or code...": "विभाग, शाखा, उप-शाखा, इमेल वा कोड खोज्नुहोस्...",
    "Recent Foreign Visits": "हालैका विदेश भ्रमणहरू",
    "Recent Foreign Visits (Assigned Directorate)": "हालैका विदेश भ्रमणहरू (तोकिएको निर्देशनालय)",
    "Recent System Activities": "हालैका प्रणाली गतिविधिहरू",
    "Upcoming & Ongoing Visits": "आगामी र चालु भ्रमणहरू",
    "Upcoming & Ongoing Office Visits": "आगामी र चालु कार्यालय भ्रमणहरू",
    "Country-wise Distribution": "देश अनुसार वितरण",
    "Country-wise Distribution (Top Destinations)": "देश अनुसार वितरण (प्रमुख गन्तव्यहरू)",
    "Add Employee": "कर्मचारी थप्नुहोस्",
    "Employee Directory": "कर्मचारी निर्देशिका",
    "Add Foreign Visit Record": "विदेश भ्रमण अभिलेख थप्नुहोस्",
    "Foreign Visit Records": "विदेश भ्रमण अभिलेखहरू",
    "+ Add Visit Record": "+ भ्रमण अभिलेख थप्नुहोस्",
    "Visit Records": "भ्रमण अभिलेखहरू",
    "Save Foreign Visit": "विदेश भ्रमण सेभ गर्नुहोस्",
    "Save Changes": "परिवर्तन सेभ गर्नुहोस्",
    "Cancel": "रद्द गर्नुहोस्",
    "Search": "खोज्नुहोस्",
    "Clear": "खाली गर्नुहोस्",
    "Reset Password": "पासवर्ड रिसेट",
    "Back to Directorate Accounts": "निर्देशनालय खातामा फर्कनुहोस्",
    "+ Create Directorate Account": "+ निर्देशनालय खाता सिर्जना",
    "Registered Directorate Accounts": "दर्ता भएका निर्देशनालय खाताहरू",
    "Recorded Portal Activities": "अभिलेखित पोर्टल गतिविधिहरू",
    "Search & Select Employee": "कर्मचारी खोज्नुहोस् र छान्नुहोस्",
    "Complete Foreign Visit History": "संपूर्ण विदेश भ्रमण इतिहास",
    "Country-wise Visit Statistics": "देश अनुसार भ्रमण तथ्याङ्क",
    "Fiscal-Year-wise Visit Statistics": "आर्थिक वर्ष अनुसार भ्रमण तथ्याङ्क",
    "Agency-wise Visit History": "निकाय अनुसार भ्रमण इतिहास",
    "Previous Sending Offices": "अघिल्ला पठाउने कार्यालयहरू",
    "TA / DA Statistics": "TA / DA तथ्याङ्क",
    "Edit Employee": "कर्मचारी सम्पादन",
    "Employee Details": "कर्मचारी विवरण",
    "Edit Foreign Visit": "विदेश भ्रमण सम्पादन",
    "Foreign Visit Details": "विदेश भ्रमण विवरण",
    "Edit Directorate Account": "निर्देशनालय खाता सम्पादन",
    "Directorate Account Details": "निर्देशनालय खाता विवरण",
    "Reset Directorate Password": "निर्देशनालय पासवर्ड रिसेट"
  };

  function normalizeText(str) {
    return String(str || "").replace(/\s+/g, " ").trim();
  }

  function translateDynamic(norm) {
    var m;
    if ((m = norm.match(/^(\d+)\s+active accounts$/))) {
      return m[1] + " सक्रिय खाताहरू";
    }
    if ((m = norm.match(/^(\d+)\s+currently ongoing$/))) {
      return m[1] + " हाल चालु";
    }
    if ((m = norm.match(/^FY\s+(.+)$/))) {
      return "आ.व. " + m[1];
    }
    if ((m = norm.match(/^Directorate Dashboard\s*•\s*FY\s+(.+)$/))) {
      return "निर्देशनालय ड्यासबोर्ड • आ.व. " + m[1];
    }
    if ((m = norm.match(/^(TA|DA):\s*(.+)$/))) {
      var mapped = EN_TO_NE[m[2]] || m[2];
      return m[1] + ": " + mapped;
    }
    if ((m = norm.match(/^(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})$/))) {
      return m[1] + " देखि " + m[2];
    }
    if ((m = norm.match(/^BS:\s*(.+?)\s+to\s+(.+?)\s*•\s*AD:\s*(.+?)\s+to\s+(.+)$/))) {
      return "वि.सं.: " + m[1] + " देखि " + m[2] + " • ई.सं.: " + m[3] + " देखि " + m[4];
    }
    if ((m = norm.match(/^(.+?)\s+Dashboard$/))) {
      return m[1] + " ड्यासबोर्ड";
    }
    return null;
  }

  function translateText(text, targetLang) {
    var lang = targetLang || currentLang;
    if (lang !== "ne") return text;
    var norm = normalizeText(text);
    if (!norm) return text;
    if (Object.prototype.hasOwnProperty.call(EN_TO_NE, norm)) {
      return EN_TO_NE[norm];
    }
    return translateDynamic(norm);
  }

  var isApplying = false;
  var observer = null;

  function shouldSkipElement(el) {
    if (!el || el.nodeType !== 1) return true;
    var tag = el.tagName;
    if (
      tag === "SCRIPT" ||
      tag === "STYLE" ||
      tag === "NOSCRIPT" ||
      tag === "CODE" ||
      tag === "PRE" ||
      tag === "SVG"
    ) {
      return true;
    }
    if (el.id === "nea-pdf-host" || el.id === "nepalClock" || el.id === "neaLangToggle") {
      return true;
    }
    if (el.hasAttribute && el.hasAttribute("data-no-i18n")) {
      return true;
    }
    if (el.closest && el.closest("#nea-pdf-host, [data-no-i18n], #neaLangToggle")) {
      return true;
    }
    return false;
  }

  function processTextNode(node) {
    if (!node || node.nodeType !== 3) return;
    var parent = node.parentNode;
    if (!parent || shouldSkipElement(parent)) return;

    // Remember original English text on the text node the first time we see it.
    if (typeof node._i18nEn === "undefined") {
      var raw = node.nodeValue;
      var norm = normalizeText(raw);
      if (!norm) return;
      // Only track text nodes that actually have a translation (static or dynamic).
      if (translateText(norm, "ne") === null) return;
      node._i18nEn = raw;
      node._i18nLead = (raw.match(/^\s*/) || [""])[0];
      node._i18nTrail = (raw.match(/\s*$/) || [""])[0];
    }

    if (currentLang === "ne") {
      var translated = translateText(node._i18nEn, "ne");
      if (translated) {
        var nextVal = (node._i18nLead || "") + translated + (node._i18nTrail || "");
        if (node.nodeValue !== nextVal) {
          node.nodeValue = nextVal;
        }
      }
    } else {
      if (node.nodeValue !== node._i18nEn) {
        node.nodeValue = node._i18nEn;
      }
    }
  }

  function processAttributes(el) {
    if (shouldSkipElement(el)) return;
    var attrs = ["placeholder", "title", "aria-label"];
    for (var i = 0; i < attrs.length; i++) {
      var attr = attrs[i];
      if (!el.hasAttribute(attr)) continue;
      var key = "_i18nAttr_" + attr;
      if (typeof el[key] === "undefined") {
        var val = el.getAttribute(attr);
        var norm = normalizeText(val);
        if (!norm || !Object.prototype.hasOwnProperty.call(EN_TO_NE, norm)) continue;
        el[key] = val;
      }
      if (currentLang === "ne") {
        var tr = translateText(el[key], "ne");
        if (tr && el.getAttribute(attr) !== tr) {
          el.setAttribute(attr, tr);
        }
      } else {
        if (el.getAttribute(attr) !== el[key]) {
          el.setAttribute(attr, el[key]);
        }
      }
    }
  }

  function applyTranslations(root) {
    var scope = root || document.body;
    if (!scope) return;

    isApplying = true;
    try {
      document.documentElement.lang = currentLang === "ne" ? "ne" : "en";

      // Translate document title
      if (typeof document._i18nTitleEn === "undefined") {
        document._i18nTitleEn = document.title;
      }
      if (currentLang === "ne") {
        var trTitle = translateText(document._i18nTitleEn, "ne");
        if (trTitle) document.title = trTitle;
      } else {
        document.title = document._i18nTitleEn;
      }

      if (scope.nodeType === 1) {
        processAttributes(scope);
      }

      var walker = document.createTreeWalker(
        scope,
        NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
        null
      );
      var current;
      while ((current = walker.nextNode())) {
        if (current.nodeType === 1) {
          processAttributes(current);
        } else if (current.nodeType === 3) {
          processTextNode(current);
        }
      }

      updateToggleButtons();
    } finally {
      isApplying = false;
    }
  }

  function updateToggleButtons() {
    var toggle = document.getElementById("neaLangToggle");
    if (!toggle) return;
    var isNe = currentLang === "ne";
    toggle.classList.toggle("is-nepali", isNe);
    toggle.setAttribute("aria-checked", isNe ? "true" : "false");
    toggle.setAttribute(
      "title",
      isNe ? "Switch to English (अंग्रेजी)" : "नेपालीमा परिवर्तन गर्नुहोस् (Switch to Nepali)"
    );
  }

  function buildToggleElement() {
    var btn = document.createElement("button");
    btn.id = "neaLangToggle";
    btn.type = "button";
    btn.className = "lang-switch no-print" + (currentLang === "ne" ? " is-nepali" : "");
    btn.setAttribute("role", "switch");
    btn.setAttribute("aria-checked", currentLang === "ne" ? "true" : "false");
    btn.setAttribute("aria-label", "Toggle language between English and Nepali");
    btn.setAttribute(
      "title",
      currentLang === "ne"
        ? "Switch to English (अंग्रेजी)"
        : "नेपालीमा परिवर्तन गर्नुहोस् (Switch to Nepali)"
    );

    btn.innerHTML =
      '<span class="lang-switch-label lang-switch-en">EN</span>' +
      '<span class="lang-switch-track" aria-hidden="true">' +
      '<span class="lang-switch-thumb"></span>' +
      "</span>" +
      '<span class="lang-switch-label lang-switch-ne">नेपाली</span>';

    btn.addEventListener("click", function () {
      setLang(currentLang === "ne" ? "en" : "ne");
    });

    return btn;
  }

  function mountToggle() {
    if (document.getElementById("neaLangToggle")) {
      updateToggleButtons();
      return;
    }

    // Authenticated pages: place inside .main .header .header-actions
    var headerActions = document.querySelector(".main .header .header-actions");
    if (headerActions) {
      headerActions.appendChild(buildToggleElement());
      return;
    }

    // Login page: place at top-right of .login-box or .nea-header
    var loginHeader = document.querySelector(".login-container .nea-header");
    if (loginHeader) {
      var toggle = buildToggleElement();
      toggle.classList.add("lang-toggle-login");
      loginHeader.appendChild(toggle);
    }
  }

  function setLang(lang) {
    var next = lang === "ne" ? "ne" : "en";
    if (next === currentLang) {
      updateToggleButtons();
      return;
    }
    currentLang = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, currentLang);
    } catch (e) {
      // Ignore storage errors
    }
    applyTranslations(document.body);
    try {
      window.dispatchEvent(
        new CustomEvent("nea:langchange", { detail: { lang: currentLang } })
      );
    } catch (e2) {
      // Ignore
    }
  }

  function startObserver() {
    if (observer || !window.MutationObserver || !document.body) return;
    observer = new MutationObserver(function (mutations) {
      if (isApplying) return;
      if (!document.getElementById("langToggle")) {
        mountToggle();
      }
      if (currentLang !== "ne") return;
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === "childList") {
          for (var j = 0; j < m.addedNodes.length; j++) {
            var added = m.addedNodes[j];
            if (added.nodeType === 1 && !shouldSkipElement(added)) {
              applyTranslations(added);
            } else if (added.nodeType === 3) {
              isApplying = true;
              try {
                processTextNode(added);
              } finally {
                isApplying = false;
              }
            }
          }
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function init() {
    mountToggle();
    applyTranslations(document.body);
    startObserver();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.NEAI18n = {
    getLang: function () {
      return currentLang;
    },
    setLang: setLang,
    toggleLang: function () {
      setLang(currentLang === "ne" ? "en" : "ne");
    },
    t: function (text) {
      if (currentLang === "ne") {
        return translateText(text, "ne") || text;
      }
      return text;
    },
    apply: applyTranslations,
    mountToggle: mountToggle
  };
})(window, document);

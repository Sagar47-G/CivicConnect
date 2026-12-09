# CivicConnect — Community Issue Reporting & Resolution Tracking System

**Course:** VTU Community / Societal Project (`BCS308P1`)  
**Institution:** Sahyadri College of Engineering & Management, Mangaluru  
**Team:** Sujan Nagekar, Abhishek Yadav, Rahul Rathod, Sagar G  

---

## Features
- **HTML5, CSS3 & Vanilla JavaScript Frontend** with responsive civic-tech UI.
- **Node.js Backend (`server.js`) & Built-in SQLite Database (`db/civicconnect.db`)** — zero external dependencies required (`node:sqlite`, `node:http`, `node:crypto`).
- **Secure Authentication:** Resident registration, Resident & Administrator role-based login, salted `scrypt` password hashing, and database-backed `HttpOnly` session cookies.
- **Resident Workflow:** Submit complaints with predefined categories (*Damaged Roads, Garbage Overflow, Water Leakage, Blocked Drainage, Broken Streetlights, Other Civic Issue*), location details, description, and photograph upload (`PNG/JPG/WEBP`).
- **Resolution Tracking & Audit Trail:** Live status tracking (`Pending` → `In Progress` → `Resolved`) with full timestamped history timeline.
- **Administrator Portal:** Filter/search all community complaints, inspect uploaded photographs, add official remarks, and update resolution statuses.

---

## Requirements
- **Node.js v22.5.0 or higher** (tested on **Node.js v24.13.1**).  
  No `npm install` is needed because CivicConnect uses Node.js's built-in `node:sqlite`, `node:http`, and `node:crypto` modules.

---

## How to Run
1. Open a terminal in the `CivicConnect` folder (or double-click `start.bat` on Windows).
2. Run:
   ```bash
   node server.js
   ```
3. Open your browser to:
   ```
   http://127.0.0.1:3000
   ```

---

## Demo Accounts (Pre-seeded in SQLite)
| Role | Email | Password |
|---|---|---|
| **Administrator** | `admin@civicconnect.in` | `Admin@123` |
| **Resident** | `resident@civicconnect.in` | `Resident@123` |

You can also register new resident accounts directly from `/login.html`.

---

## Project Structure
```
CivicConnect/
├── server.js             # HTTP server, REST API, session auth, static & upload serving
├── start.bat             # One-click Windows launcher
├── package.json
├── db/
│   ├── database.js       # SQLite connection, scrypt hashing, auto-initialization & seeding
│   ├── schema.sql        # Relational SQL schema (users, sessions, complaints, complaint_history)
│   └── civicconnect.db   # Auto-created SQLite database file
├── uploads/              # Uploaded complaint photographs
└── public/
    ├── index.html        # Landing page, workflow overview & live community statistics
    ├── login.html        # Resident / Admin login & Resident registration
    ├── dashboard.html    # Resident portal (report issue, track status, community board)
    ├── admin.html        # Administrator review & status management dashboard
    ├── css/
    │   └── styles.css    # Complete stylesheet
    └── js/
        ├── api.js        # Fetch API wrapper, auth guard & toast helper
        ├── auth.js       # Login & registration form handlers
        ├── dashboard.js  # Resident complaint form, photo preview, tracking modal
        └── admin.js      # Admin filtering, photo inspection & status update workflow
```

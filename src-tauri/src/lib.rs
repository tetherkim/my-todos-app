use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{Manager, State};

#[derive(Serialize, Deserialize, Debug)]
struct Todo {
    id: i64,
    task: String,
    completed: bool,
    created_date: String,
    is_focus: bool,
    total_time: i64,
    timer_start: Option<i64>,
    estimated_time: i64,
}

#[derive(Serialize, Deserialize, Debug)]
struct Marking {
    id: i64,
    start_date: String,
    end_date: String,
    label: String,
    category: String,
    batch_id: String,
}

#[derive(Serialize, Deserialize, Debug)]
struct MarkingProgress {
    batch_id: String,
    label: String,
    category: String,
    total_tasks: i64,
    completed_tasks: i64,
    percentage: f64,
    total_duration: i64,
}

#[derive(Serialize, Deserialize, Debug)]
struct MonthlyStats {
    category: String,
    month: String,
    total_tasks: i64,
    completed_tasks: i64,
    percentage: f64,
}

struct DbConnection(Mutex<Connection>);

#[tauri::command]
fn get_todos(date_filter: Option<String>, state: State<'_, DbConnection>) -> Result<Vec<Todo>, String> {
    let conn = state.0.lock().unwrap();
    let mut query = "SELECT id, task, completed, created_date, is_focus, total_time, timer_start, estimated_time FROM todos".to_string();
    let mut params_vec: Vec<String> = Vec::new();
    if let Some(date) = date_filter {
        query.push_str(" WHERE created_date = ?1");
        params_vec.push(date);
    }
    let mut stmt = conn.prepare(&query).map_err(|e| format!("조회 준비 실패: {}", e))?;
    let todo_iter = stmt.query_map(rusqlite::params_from_iter(params_vec), |row| {
        Ok(Todo { 
            id: row.get(0)?, 
            task: row.get(1)?, 
            completed: row.get(2)?, 
            created_date: row.get(3)?,
            is_focus: row.get(4)?,
            total_time: row.get(5)?,
            timer_start: row.get(6)?,
            estimated_time: row.get(7)?,
        })
    }).map_err(|e| format!("조회 실패: {}", e))?;
    let mut todos = Vec::new();
    for todo in todo_iter { todos.push(todo.map_err(|e| e.to_string())?); }
    Ok(todos)
}

#[tauri::command]
fn add_todo(task: String, created_date: String, is_focus: bool, estimated_time: i64, state: State<'_, DbConnection>) -> Result<i64, String> {
    let conn = state.0.lock().unwrap();
    conn.execute(
        "INSERT INTO todos (task, completed, created_date, is_focus, total_time, estimated_time) VALUES (?1, ?2, ?3, ?4, 0, ?5)", 
        params![task, false, created_date, is_focus, estimated_time]
    ).map_err(|e| format!("추가 실패: {}", e))?;
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
fn toggle_todo(id: i64, completed: bool, state: State<'_, DbConnection>) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    conn.execute("UPDATE todos SET completed = ?1 WHERE id = ?2", params![completed, id]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn toggle_todo_focus(id: i64, is_focus: bool, state: State<'_, DbConnection>) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    conn.execute("UPDATE todos SET is_focus = ?1 WHERE id = ?2", params![is_focus, id]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn start_timer(id: i64, state: State<'_, DbConnection>) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() as i64;
    conn.execute("UPDATE todos SET timer_start = ?1 WHERE id = ?2", params![now, id])
        .map_err(|e| format!("타이머 시작 실패: {}", e))?;
    Ok(())
}

#[tauri::command]
fn stop_timer(id: i64, state: State<'_, DbConnection>) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() as i64;
    let timer_start: Option<i64> = conn.query_row(
        "SELECT timer_start FROM todos WHERE id = ?1",
        params![id],
        |row| row.get(0)
    ).map_err(|e| format!("타이머 정보 조회 실패: {}", e))?;

    if let Some(start) = timer_start {
        let elapsed = now - start;
        if elapsed > 0 {
            conn.execute(
                "UPDATE todos SET total_time = total_time + ?1, timer_start = NULL WHERE id = ?2",
                params![elapsed, id]
            ).map_err(|e| format!("타이머 중단 및 시간 합산 실패: {}", e))?;
        } else {
            conn.execute("UPDATE todos SET timer_start = NULL WHERE id = ?1", params![id])
                .map_err(|e| format!("타이머 초기화 실패: {}", e))?;
        }
    }
    Ok(())
}

#[tauri::command]
fn delete_todo(id: i64, state: State<'_, DbConnection>) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    conn.execute("DELETE FROM todos WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn get_markings(state: State<'_, DbConnection>) -> Result<Vec<Marking>, String> {
    let conn = state.0.lock().unwrap();
    let mut stmt = conn.prepare("SELECT id, start_date, end_date, label, category, batch_id FROM markings").map_err(|e| e.to_string())?;
    let marking_iter = stmt.query_map([], |row| {
        Ok(Marking { id: row.get(0)?, start_date: row.get(1)?, end_date: row.get(2)?, label: row.get(3)?, category: row.get(4)?, batch_id: row.get(5)? })
    }).map_err(|e| e.to_string())?;
    let mut markings = Vec::new();
    for m in marking_iter { markings.push(m.map_err(|e| e.to_string())?); }
    Ok(markings)
}

#[tauri::command]
fn add_marking(start_date: String, end_date: String, label: String, category: String, batch_id: String, state: State<'_, DbConnection>) -> Result<i64, String> {
    let conn = state.0.lock().unwrap();
    conn.execute(
        "INSERT INTO markings (start_date, end_date, label, category, batch_id) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![start_date, end_date, label, category, batch_id],
    ).map_err(|e| format!("마킹 추가 실패: {}", e))?;
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
fn delete_marking(id: i64, state: State<'_, DbConnection>) -> Result<(), String> {
    let conn = state.0.lock().unwrap();
    let batch_id: String = conn.query_row(
        "SELECT batch_id FROM markings WHERE id = ?1",
        params![id],
        |row| row.get(0)
    ).map_err(|e| format!("배치 ID 조회 실패: {}", e))?;
    conn.execute("DELETE FROM markings WHERE batch_id = ?1", params![batch_id])
        .map_err(|e| format!("일괄 삭제 실패: {}", e))?;
    Ok(())
}

#[tauri::command]
fn get_streak_dates(state: State<'_, DbConnection>) -> Result<Vec<String>, String> {
    let conn = state.0.lock().unwrap();
    let mut stmt = conn.prepare(
        "SELECT created_date FROM todos 
         GROUP BY created_date 
         HAVING COUNT(*) > 0 AND SUM(CASE WHEN completed = 0 THEN 1 ELSE 0 END) = 0"
    ).map_err(|e| e.to_string())?;
    let date_iter = stmt.query_map([], |row| row.get(0)).map_err(|e| e.to_string())?;
    let mut dates = Vec::new();
    for date in date_iter { dates.push(date.map_err(|e| e.to_string())?); }
    Ok(dates)
}

#[tauri::command]
fn get_marking_progress(month_filter: String, state: State<'_, DbConnection>) -> Result<Vec<MarkingProgress>, String> {
    let conn = state.0.lock().unwrap();
    
    let mut stmt = conn.prepare(
        "SELECT label, category 
         FROM markings 
         WHERE start_date LIKE ?1 OR end_date LIKE ?1
         GROUP BY label, category"
    ).map_err(|e| e.to_string())?;

    let progress_iter = stmt.query_map(params![format!("{}%", month_filter)], |row| {
        let label: String = row.get(0)?;
        let category: String = row.get(1)?;

        // 통계 및 누적 시간 합산
        let stats: (i64, i64, i64) = conn.query_row(
            "SELECT COUNT(DISTINCT t.id), 
                    SUM(CASE WHEN t.completed = 1 THEN 1 ELSE 0 END),
                    SUM(t.total_time)
             FROM todos t
             WHERE EXISTS (
                 SELECT 1 FROM markings m 
                 WHERE m.label = ?1 
                 AND t.created_date BETWEEN m.start_date AND m.end_date
             )
             AND t.created_date LIKE ?2
             AND t.is_focus = 1",
            params![label, format!("{}%", month_filter)],
            |r| Ok((r.get(0)?, r.get::<_, Option<i64>>(1)?.unwrap_or(0), r.get::<_, Option<i64>>(2)?.unwrap_or(0)))
        ).map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;

        let total = stats.0;
        let completed = stats.1;
        let total_duration = stats.2;
        let percentage = if total > 0 { (completed as f64 / total as f64) * 100.0 } else { 0.0 };

        Ok(MarkingProgress {
            batch_id: label.clone(),
            label,
            category,
            total_tasks: total,
            completed_tasks: completed,
            percentage,
            total_duration,
        })
    }).map_err(|e| e.to_string())?;

    let mut results = Vec::new();
    for p in progress_iter { results.push(p.map_err(|e| e.to_string())?); }
    Ok(results)
}

#[tauri::command]
fn get_monthly_comparison(current_month: String, last_month: String, state: State<'_, DbConnection>) -> Result<Vec<MonthlyStats>, String> {
    let conn = state.0.lock().unwrap();
    let months = vec![current_month, last_month];
    let mut results = Vec::new();
    for m in months {
        let mut stmt = conn.prepare(
            "SELECT m.label, COUNT(DISTINCT t.id), SUM(CASE WHEN t.completed = 1 THEN 1 ELSE 0 END) 
             FROM todos t
             JOIN markings m ON t.created_date BETWEEN m.start_date AND m.end_date
             WHERE t.created_date LIKE ?1 
             AND t.is_focus = 1
             GROUP BY m.label"
        ).map_err(|e| e.to_string())?;
        let stats_iter = stmt.query_map(params![format!("{}%", m)], |row| {
            let label: String = row.get(0)?;
            let total: i64 = row.get(1)?;
            let completed: i64 = row.get::<_, Option<i64>>(2)?.unwrap_or(0);
            let percentage = if total > 0 { (completed as f64 / total as f64) * 100.0 } else { 0.0 };
            Ok(MonthlyStats { category: label, month: m.clone(), total_tasks: total, completed_tasks: completed, percentage })
        }).map_err(|e| e.to_string())?;
        for s in stats_iter { results.push(s.map_err(|e| e.to_string())?); }
    }
    Ok(results)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let app_handle = app.handle();
            let app_dir = app_handle.path().app_data_dir().expect("데이터 디렉토리 찾기 실패");
            std::fs::create_dir_all(&app_dir).expect("디렉토리 생성 실패");
            let db_path = app_dir.join("todos.db");
            let conn = Connection::open(db_path).expect("DB 연결 실패");
            
            conn.execute("CREATE TABLE IF NOT EXISTS todos (id INTEGER PRIMARY KEY, task TEXT NOT NULL, completed BOOLEAN NOT NULL, created_date TEXT NOT NULL DEFAULT '', is_focus BOOLEAN NOT NULL DEFAULT 0, total_time INTEGER NOT NULL DEFAULT 0, timer_start INTEGER, estimated_time INTEGER NOT NULL DEFAULT 0)", []).expect("테이블 생성 실패");
            conn.execute("CREATE TABLE IF NOT EXISTS markings (id INTEGER PRIMARY KEY, start_date TEXT NOT NULL, end_date TEXT NOT NULL, label TEXT NOT NULL, category TEXT NOT NULL, batch_id TEXT NOT NULL DEFAULT '')", []).expect("마킹 테이블 생성 실패");
            
            let _ = conn.execute("ALTER TABLE markings ADD COLUMN batch_id TEXT NOT NULL DEFAULT ''", []);
            let _ = conn.execute("ALTER TABLE todos ADD COLUMN created_date TEXT NOT NULL DEFAULT ''", []);
            let _ = conn.execute("ALTER TABLE todos ADD COLUMN is_focus BOOLEAN NOT NULL DEFAULT 0", []);
            let _ = conn.execute("ALTER TABLE todos ADD COLUMN total_time INTEGER NOT NULL DEFAULT 0", []);
            let _ = conn.execute("ALTER TABLE todos ADD COLUMN timer_start INTEGER", []);
            let _ = conn.execute("ALTER TABLE todos ADD COLUMN estimated_time INTEGER NOT NULL DEFAULT 0", []);
            
            app.manage(DbConnection(Mutex::new(conn)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_todos, add_todo, toggle_todo, toggle_todo_focus, start_timer, stop_timer, delete_todo, get_markings, add_marking, delete_marking, get_streak_dates, get_marking_progress, get_monthly_comparison])
        .run(tauri::generate_context!())
        .expect("앱 실행 실패");
}

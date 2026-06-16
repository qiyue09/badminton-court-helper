# 羽毛球场地预约助手 (Badminton Court Helper)

自动化羽毛球场地预约系统,支持捡漏监控、计划预约和空场池查询功能。

## ✨ 功能特性

### 🎯 核心功能

- **捡漏监控** - 自动监控释放的场地,第一时间抢订
- **计划预约** - 提前设置预约计划,系统自动执行
- **空场池查询** - 实时查询未来4天的可用场地
- **多用户支持** - 支持多个用户账号同时运行
- **同步预约** - 从学校系统同步已有预约记录
- **一键取消** - 支持本地和学校系统双向取消预约

### 🚀 技术亮点

- 自动处理验证码识别
- WebSocket 实时推送监控结果
- iOS 风格滑动交互界面
- 后台任务自动恢复机制
- 数据库迁移工具

## 📋 技术栈

### 前端
- **React 18** + **TypeScript**
- **Vite** - 构建工具
- **Tailwind CSS** - 样式框架
- **Framer Motion** - 动画效果
- **Zustand** - 状态管理
- **Ant Design** / **Arco Design** - UI 组件库
- **React Router** - 路由管理

### 后端
- **FastAPI** - Python Web 框架
- **SQLAlchemy** - ORM
- **SQLite** - 数据库
- **WebSocket** - 实时通信
- **Requests** - HTTP 客户端

## 🏗️ 项目结构

```
badminton-court-helper.react/
├── src/                    # 前端源代码
│   ├── components/        # 通用组件
│   │   ├── PageIndicator.tsx
│   │   └── SwipeNavigator.tsx
│   ├── pages/            # 页面组件
│   │   ├── PickupPage.tsx    # 捡漏页面
│   │   ├── PlanPage.tsx      # 计划页面
│   │   └── MigratePage.tsx   # 数据库迁移页面
│   ├── lib/              # 工具库
│   │   ├── api.ts           # API 调用
│   │   ├── store.ts         # 状态管理
│   │   └── utils.ts         # 工具函数
│   ├── App.tsx           # 主应用组件
│   └── main.tsx          # 入口文件
├── backend/              # 后端源代码
│   ├── app/
│   │   ├── api/
│   │   │   ├── routes.py     # API 路由
│   │   │   └── schemas.py    # 数据模型
│   │   ├── services/
│   │   │   ├── court_pool.py      # 空场池服务
│   │   │   ├── monitor_task.py    # 监控任务服务
│   │   │   ├── xjtu_client.py     # 西交大客户端
│   │   │   └── ws.py              # WebSocket 服务
│   │   ├── models.py       # 数据库模型
│   │   ├── database.py     # 数据库配置
│   │   ├── auth.py         # 认证模块
│   │   ├── config.py       # 配置文件
│   │   └── main.py         # FastAPI 入口
│   ├── badminton_booking/  # 爬虫模块
│   │   ├── main.py            # XJTUClient 实现
│   │   ├── session_helper.py  # Session 管理
│   │   └── slider.py          # 滑块验证
│   └── data.db           # SQLite 数据库(已忽略)
├── .gitignore
├── package.json
├── vite.config.ts
├── tsconfig.json
└── tailwind.config.js
```

## 🚀 快速开始

### 前置要求

- Node.js >= 16
- Python >= 3.9
- pip (Python 包管理器)

### 安装步骤

#### 1. 克隆仓库

```bash
git clone https://github.com/your-username/badminton-court-helper.git
cd badminton-court-helper
```

#### 2. 安装前端依赖

```bash
npm install
```

#### 3. 安装后端依赖

```bash
cd backend
python -m venv venv
source venv/bin/activate  # Windows: venv\Scripts\activate
pip install -r requirements.txt
```

#### 4. 配置环境变量

在 `backend/` 目录下创建 `.env` 文件:

```env
# 数据库配置
DATABASE_URL=sqlite:///./data.db

# 日志级别
LOG_LEVEL=INFO

# 调试模式
DEBUG=true

# 西交大账号配置(每个用户单独配置)
# 通过前端界面添加账号,无需在此配置
```

### 运行应用

#### 启动后端服务

```bash
cd backend
source venv/bin/activate
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

访问 http://localhost:8000/docs 查看 API 文档

#### 启动前端开发服务器

```bash
npm run dev
```

访问 http://localhost:5173

## 📖 使用说明

### 捡漏页面 (PickupPage)

1. **空场池查询**
   - 顶部显示未来4天的可用场地
   - 点击刷新按钮手动更新
   - 自动每2分钟轮询一次

2. **创建监控任务**
   - 选择日期、时间段、场地位置
   - 设置监控截止时间
   - 可选"接受调剂"选项
   - 点击"开始监听"创建任务

3. **管理监控任务**
   - 查看正在运行的监控任务
   - 随时停止或删除任务

### 计划页面 (PlanPage)

1. **日历视图**
   - 查看每天的预约情况
   - 绿色标记表示有预约
   - 蓝色标记表示有监控任务
   - 橙色标记表示今天

2. **我的场地**
   - 显示选定日期的所有预约
   - 支持一键取消(本地+学校系统)
   - 同步按钮从学校系统拉取最新预约

3. **快速监控**
   - 为指定日期创建快速监控任务
   - 支持自定义时间范围和截止时间

### 数据库迁移

访问 http://localhost:5173/migrate 执行数据库迁移操作。

## 🔧 API 接口

### 认证相关

- `POST /api/auth/login` - 用户登录
- `GET /api/auth/me` - 获取当前用户信息

### 预约管理

- `GET /api/booking/list?date=YYYY-MM-DD` - 获取预约列表
- `POST /api/booking/create` - 创建预约
- `POST /api/booking/{id}/cancel` - 取消预约
- `POST /api/booking/sync` - 同步学校系统预约

### 监控任务

- `GET /api/monitor/tasks` - 获取监控任务列表
- `POST /api/monitor/tasks` - 创建监控任务
- `DELETE /api/monitor/tasks/{id}` - 删除监控任务

### 空场池

- `GET /api/court-pool/query` - 查询空场池缓存
- `POST /api/court-pool/refresh` - 立即刷新空场池

### 数据库迁移

- `POST /api/admin/migrate` - 执行数据库迁移

## ⚙️ 配置说明

### 服务ID配置

在 `backend/app/config.py` 中配置可用的场地服务ID:

```python
SERVICE_IDS = {
    "main": "xxx",      # 主校区
    "east": "yyy",      # 东校区
}
```

### 监控间隔配置

在 `backend/app/services/court_pool.py` 中配置:

```python
POLL_INTERVAL = 120  # 轮询间隔(秒)
MAX_DAYS_AHEAD = 4   # 查询未来天数
```

## 🔐 安全注意事项

⚠️ **重要**: 以下文件包含敏感信息,已被 `.gitignore` 忽略,**切勿上传到 Git**:

- `.env` - 环境变量(数据库URL等)
- `config.json` - 配置文件(可能包含账号密码)
- `*.db` - 数据库文件(包含用户数据)
- `logs/*.log` - 日志文件

## 🛠️ 开发指南

### 前端开发

```bash
# 开发模式
npm run dev

# 构建生产版本
npm run build

# 预览构建结果
npm run preview
```

### 后端开发

```bash
# 激活虚拟环境
source venv/bin/activate

# 运行开发服务器
uvicorn app.main:app --reload

# 运行测试
pytest
```

### 代码规范

- 前端: TypeScript + ESLint + Prettier
- 后端: Black + Flake8

## 📝 更新日志

### 2026-06-15

- ✅ 新增空场池独立服务模块
- ✅ 新增同步预约一键取消功能
- ✅ 修复监控任务删除后重现问题
- ✅ 优化日历"今天"标识显示
- ✅ 改进 WheelPicker iOS 风格滚动体验
- ✅ 替换导航指示器为 iOS 分段控制器

## 🤝 贡献指南

欢迎提交 Issue 和 Pull Request!

1. Fork 本仓库
2. 创建特性分支 (`git checkout -b feature/AmazingFeature`)
3. 提交更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 开启 Pull Request

## 📄 许可证

本项目仅供学习和研究使用。

## ⚠️ 免责声明

- 本项目仅用于个人学习和技术研究
- 请勿用于商业目的或恶意刷票
- 使用本项目造成的任何后果由使用者自行承担
- 请遵守学校相关规定,合理使用场地资源

## 📞 联系方式

如有问题或建议,请提交 Issue 或通过以下方式联系:

- GitHub Issues: [提交问题](https://github.com/your-username/badminton-court-helper/issues)

---

**祝约场顺利! 🏸**

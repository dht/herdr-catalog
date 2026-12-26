// Local macOS preview. No script messages, file URLs, persistent profile or
// automatic URLs from saved or remotely supplied pane props.
#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>
#import <objc/runtime.h>

static BOOL localPage(NSURL *url) {
    NSString *host = url.host.lowercaseString;
    return [@[@"http", @"https"] containsObject:url.scheme.lowercaseString ?: @""] &&
           [@[@"localhost", @"127.0.0.1", @"::1", @"[::1]"] containsObject:host ?: @""] &&
           !url.user && !url.password && (!url.port || (url.port.integerValue > 0 && url.port.integerValue <= 65535));
}

enum { WebPane, GodotPane, UnityPane, ScenesPane, CompanyPane, GanttPane, SQLitePane, FirstStudioPane, LastStudioPane = 21 };

static NSString *clayPage(unsigned char kind) {
    if (kind >= FirstStudioPane && kind <= LastStudioPane) {
        NSArray *pages = @[
            @"post#short-post",
            @"post#long-form",
            @"post#thread",
            @"image#poster",
            @"image#pattern",
            @"image#adjust",
            @"image#crop",
            @"audio#tone",
            @"audio#noise",
            @"audio#narration",
            @"audio#announcement",
            @"video#shot",
            @"video#storyboard",
            @"character#profile",
            @"character#turnaround",
        ];
        return [@"http://127.0.0.1:5186/studio/" stringByAppendingString:pages[kind - FirstStudioPane]];
    }
    switch (kind) {
        case CompanyPane: return @"http://127.0.0.1:5186/?view=company";
        case GanttPane: return @"http://127.0.0.1:5186/?view=gantt";
        case SQLitePane: return @"http://127.0.0.1:5186/?view=sqlite";
        case ScenesPane: return @"http://127.0.0.1:5186/?view=scenes";
        default: return @"http://localhost:5173/?view=scenes";
    }
}

static NSString *fpsLabel(NSNumber *sample) {
    if (![sample isKindOfClass:NSNumber.class] || !isfinite(sample.doubleValue)) return @"— FPS";
    double fps = sample.doubleValue;
    // A negative sample encodes -(browser FPS + 1), including zero.
    return fps < 0 ? [NSString stringWithFormat:@"Web %.0f FPS", -fps-1]
                   : [NSString stringWithFormat:@"Render %.0f FPS", fps];
}

@interface HerdrWebPane : NSView <WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, NSOpenSavePanelDelegate>
@property(strong) WKWebView *page;
@property(strong) NSTextField *address;
@property(strong) NSTextField *notice;
@property(copy) NSString *origin;
@property(strong) NSTask *game;
@property(strong) NSFileHandle *control;
@property(strong) NSURL *project;
@property(strong) NSButton *rebuild, *restart, *stop;
@property BOOL gamePane, unity, generic;
@property(strong) NSTextField *fps;
@property(strong) NSTimer *meter;
@property BOOL sampling, company, studio;
@property(strong) id dragMonitor;
@property(strong) NSTextField *dragBadge;
@property(copy) NSString *dragTemplate;
@property BOOL dragInside;
- (void)endLibraryDrag;
@end

static NSString *pageOrigin(NSURL *url) {
    return [NSString stringWithFormat:@"%@://%@:%@",url.scheme.lowercaseString,url.host.lowercaseString,
            url.port ?: ([url.scheme.lowercaseString isEqual:@"https"] ? @443 : @80)];
}

// Only a catalog identifier crosses into WebKit. No brief, file or clipboard data.
static BOOL libraryID(NSString *value) {
    if (!value.length || value.length > 48) return NO;
    for (NSUInteger i = 0; i < value.length; ++i) {
        unichar c = [value characterAtIndex:i];
        if ((c < 'a' || c > 'z') && !(i && (c == '-' || (c >= '0' && c <= '9')))) return NO;
    }
    return YES;
}

static BOOL viewportPoint(NSRect bounds, BOOL flipped, NSPoint point, NSPoint *result) {
    if (NSIsEmptyRect(bounds) || !NSPointInRect(point, bounds)) return NO;
    result->x = (point.x - NSMinX(bounds)) / NSWidth(bounds);
    result->y = (point.y - NSMinY(bounds)) / NSHeight(bounds);
    if (!flipped) result->y = 1 - result->y;
    return YES;
}

@implementation HerdrWebPane
- (instancetype)initWithFrame:(NSRect)frame kind:(unsigned char)kind {
    if (!(self = [super initWithFrame:frame])) return nil;
    _gamePane = kind == GodotPane || kind == UnityPane;
    _unity = kind == UnityPane;
    _company = kind == CompanyPane;
    _studio = kind >= FirstStudioPane && kind <= LastStudioPane;
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    // Only the fixed local editors persist drafts. All other panes stay ephemeral.
    config.websiteDataStore = _studio ? WKWebsiteDataStore.defaultDataStore : WKWebsiteDataStore.nonPersistentDataStore;
    config.preferences.javaScriptCanOpenWindowsAutomatically = NO;
    _page = [[WKWebView alloc] initWithFrame:NSZeroRect configuration:config];
    _page.navigationDelegate = self;
    _page.UIDelegate = self;
    _address = [NSTextField textFieldWithString:@"http://localhost:5173/"];
    _address.target = self;
    _address.action = @selector(loadAddress:);
    _address.bezelStyle = NSTextFieldRoundedBezel;
    [_address setContentCompressionResistancePriority:NSLayoutPriorityDefaultLow forOrientation:NSLayoutConstraintOrientationHorizontal];
    _notice = [NSTextField labelWithString:@"Enter a local HTTP or HTTPS address and press Return."];
    _notice.lineBreakMode = NSLineBreakByTruncatingTail;
    _generic = kind == WebPane;
    if (!_gamePane) {
        // Web content owns the whole pane. Show only transient loading and error text.
        _page.translatesAutoresizingMaskIntoConstraints = NO;
        _notice.translatesAutoresizingMaskIntoConstraints = NO;
        [self addSubview:_page];
        [self addSubview:_notice];
        [NSLayoutConstraint activateConstraints:@[
            [_page.leadingAnchor constraintEqualToAnchor:self.leadingAnchor],
            [_page.trailingAnchor constraintEqualToAnchor:self.trailingAnchor],
            [_page.topAnchor constraintEqualToAnchor:self.topAnchor],
            [_page.bottomAnchor constraintEqualToAnchor:self.bottomAnchor],
            [_notice.centerXAnchor constraintEqualToAnchor:self.centerXAnchor],
            [_notice.centerYAnchor constraintEqualToAnchor:self.centerYAnchor],
            [_notice.widthAnchor constraintLessThanOrEqualToAnchor:self.widthAnchor constant:-24]
        ]];
        if (_generic) {
            _address.translatesAutoresizingMaskIntoConstraints = NO;
            [self addSubview:_address];
            [NSLayoutConstraint activateConstraints:@[
                [_address.centerXAnchor constraintEqualToAnchor:self.centerXAnchor],
                [_address.topAnchor constraintEqualToAnchor:_notice.bottomAnchor constant:8],
                [_address.widthAnchor constraintEqualToAnchor:self.widthAnchor multiplier:0.72]
            ]];
        }
        [self prepareClay:kind];
        return self;
    }
    _notice.stringValue = _unity ? @"Choose index.html from a trusted Unity WebGL build." : @"Open a trusted project.godot file to play a temporary Web export.";
    _rebuild = [NSButton buttonWithTitle:(_unity ? @"Play Again" : @"Rebuild & Play") target:self action:@selector(play:)];
    _restart = [NSButton buttonWithTitle:@"Restart" target:self action:@selector(reload:)];
    _stop = [NSButton buttonWithTitle:@"Stop" target:self action:@selector(stopGame:)];
    _rebuild.enabled = _restart.enabled = _stop.enabled = NO;
    NSStackView *bar = [NSStackView stackViewWithViews:@[
        [NSButton buttonWithTitle:(_unity ? @"Open Build…" : @"Open Project…") target:self action:@selector(chooseProject:)],
        _rebuild, _restart, _stop, [NSView new]]];
    bar.spacing = 4;
    for (NSView *button in bar.arrangedSubviews) {
        if ([button isKindOfClass:NSButton.class]) [(NSButton *)button setControlSize:NSControlSizeSmall];
    }
    _fps = [NSTextField labelWithString:@"— FPS"];
    _fps.font = [NSFont monospacedDigitSystemFontOfSize:12 weight:NSFontWeightMedium];
    _fps.toolTip = @"Render measures scene or game frames. Web measures browser animation callbacks.";
    [_fps setContentCompressionResistancePriority:NSLayoutPriorityRequired forOrientation:NSLayoutConstraintOrientationHorizontal];
    [_notice setContentCompressionResistancePriority:NSLayoutPriorityDefaultLow forOrientation:NSLayoutConstraintOrientationHorizontal];
    for (NSView *view in @[bar,_page,_notice,_fps]) {
        view.translatesAutoresizingMaskIntoConstraints = NO;
        [self addSubview:view];
    }
    [NSLayoutConstraint activateConstraints:@[
        [bar.leadingAnchor constraintEqualToAnchor:self.leadingAnchor constant:8],
        [bar.trailingAnchor constraintEqualToAnchor:self.trailingAnchor constant:-8],
        [bar.topAnchor constraintEqualToAnchor:self.topAnchor constant:6],
        [_notice.leadingAnchor constraintEqualToAnchor:bar.leadingAnchor],
        [_fps.trailingAnchor constraintEqualToAnchor:bar.trailingAnchor],
        [_fps.centerYAnchor constraintEqualToAnchor:_notice.centerYAnchor],
        [_notice.trailingAnchor constraintEqualToAnchor:_fps.leadingAnchor constant:-8],
        [_notice.topAnchor constraintEqualToAnchor:bar.bottomAnchor constant:4],
        [_page.leadingAnchor constraintEqualToAnchor:self.leadingAnchor],
        [_page.trailingAnchor constraintEqualToAnchor:self.trailingAnchor],
        [_page.topAnchor constraintEqualToAnchor:_notice.bottomAnchor constant:4],
        [_page.bottomAnchor constraintEqualToAnchor:self.bottomAnchor]
    ]];
    return self;
}

// A restored tab has no browser history. Only auto-load a gallery identified
// by Clay's own control socket. A generic WebKit tab never starts a server.
- (void)prepareClay:(unsigned char)kind {
    BOOL catalog = self.studio || kind == CompanyPane || kind == GanttPane || kind == ScenesPane || kind == SQLitePane;
    BOOL start = catalog;
    if (catalog) self.address.stringValue = clayPage(kind);
    NSString *home = NSProcessInfo.processInfo.environment[@"HERDR_APP_HOME"];
    NSString *helper = [home stringByAppendingPathComponent:(catalog ? @"clay-data/company.py" : @"clay-data/scenes.py")];
    if (!home.length || ![NSFileManager.defaultManager isReadableFileAtPath:helper]) {
        if (start) self.notice.stringValue = @"Install the Clay helpers in this WebKit profile.";
        return;
    }
    if (start) self.notice.stringValue = @"Opening Clay…";
    NSString *initial = self.address.stringValue;
    __weak HerdrWebPane *weakPane = self;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSTask *task = [NSTask new];
        task.executableURL = [NSURL fileURLWithPath:@"/usr/bin/python3"];
        task.arguments = @[@"-I", @"-B", helper, start ? @"start" : @"status"];
        NSPipe *pipe = [NSPipe pipe];
        task.standardOutput = pipe;
        task.standardError = NSFileHandle.fileHandleWithNullDevice;
        NSString *state = nil;
        if ([task launchAndReturnError:nil]) {
            NSData *output = pipe.fileHandleForReading.readDataToEndOfFile;
            [task waitUntilExit];
            if (task.terminationStatus == 0)
                state = [[NSString alloc] initWithData:output encoding:NSUTF8StringEncoding];
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            HerdrWebPane *pane = weakPane;
            if (!pane || pane.origin || pane.address.currentEditor ||
                ![pane.address.stringValue isEqual:initial]) return;
            if ([state isEqual:@"running\n"] || [state isEqual:@"busy\n"]) {
                pane.address.stringValue = clayPage(kind);
                [pane loadAddress:nil];
            } else if (catalog) {
                pane.notice.stringValue = [state isEqual:@"occupied\n"] ?
                    @"Another server owns port 5186. Clay did not open." : @"Could not start Clay. Check Herdr Catalog.";
            }
        });
    });
}
- (void)viewDidMoveToWindow {
    [super viewDidMoveToWindow];
    if (!self.window) [self endLibraryDrag];
    [self.meter invalidate];
    self.meter = nil;
    self.fps.stringValue = @"— FPS";
    if (!self.window || !self.gamePane) return;
    __weak HerdrWebPane *weakPane = self;
    self.meter = [NSTimer scheduledTimerWithTimeInterval:1 repeats:YES block:^(NSTimer *timer) {
        HerdrWebPane *pane = weakPane;
        if (!pane) { [timer invalidate]; return; }
        if (!pane.origin || pane.sampling || pane.page.loading ||
            !(pane.window.occlusionState & NSWindowOcclusionStateVisible)) return;
        pane.sampling = YES;
        // Only a bounded number is read. No native handler is exposed to page scripts.
        // Stop the fallback frame loop automatically when polling stops.
        [pane.page evaluateJavaScript:
            @"(()=>{const game=window.__herdrGameFPS;"
             "if(Number.isFinite(game)&&game>=0&&game<=10000)return game;"
             "const now=performance.now();let m=window.__herdrWebMeter;"
             "if(!m||now-m.last>2000){m=window.__herdrWebMeter={last:now,n:0};"
             "requestAnimationFrame(function tick(t){if(m!==window.__herdrWebMeter||t-m.last>2000)return;"
             "m.n++;requestAnimationFrame(tick)});return null;}"
             "const rate=m.n*1000/(now-m.last);m.last=now;m.n=0;return -1-rate})()"
            completionHandler:^(id result, NSError *error) {
                HerdrWebPane *owner = weakPane;
                owner.sampling = NO;
                if (owner.meter == timer && owner.origin) owner.fps.stringValue = fpsLabel(result);
            }];
    }];
}
- (void)chooseProject:(id)sender {
    NSOpenPanel *picker = [NSOpenPanel openPanel];
    picker.prompt = @"Play";
    picker.message = self.unity ? @"Choose index.html in a trusted Unity WebGL export." : @"Choose project.godot from a trusted local project. Exporting can run project code.";
    picker.canChooseDirectories = NO;
    picker.allowsMultipleSelection = NO;
    picker.delegate = self;
    picker.directoryURL = self.project.URLByDeletingLastPathComponent;
    [picker beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse result) {
        if (result != NSModalResponseOK || ![picker.URL.lastPathComponent isEqual:(self.unity ? @"index.html" : @"project.godot")]) return;
        self.project = picker.URL;
        self.rebuild.enabled = YES;
        [self play:nil];
    }];
}
- (BOOL)panel:(id)sender shouldEnableURL:(NSURL *)url {
    return url.hasDirectoryPath || [url.lastPathComponent isEqual:(self.unity ? @"index.html" : @"project.godot")];
}
- (void)stopGame:(id)sender {
    [self.control closeFile];
    self.control = nil;
    self.game = nil;
    self.stop.enabled = NO;
    self.restart.enabled = NO;
    self.origin = nil;
    self.fps.stringValue = @"— FPS";
    self.address.stringValue = @"";
    [self.page stopLoading];
    [self.page loadHTMLString:@"" baseURL:nil];
    self.notice.stringValue = @"Stopped. Choose a build or play again.";
}
- (void)dealloc {
    [_meter invalidate];
    [_control closeFile];
}
- (void)play:(id)sender {
    if (!self.project) return;
    [self stopGame:nil];
    self.notice.stringValue = [NSString stringWithFormat:(self.unity ? @"Serving %@…" : @"Exporting %@…"),self.project.URLByDeletingLastPathComponent.lastPathComponent];
    NSString *folder = NSProcessInfo.processInfo.arguments.firstObject.stringByDeletingLastPathComponent;
    NSString *helper = [folder stringByAppendingPathComponent:(self.unity ? @"unity.py" : @"godot.py")];
    NSTask *task = [NSTask new];
    task.executableURL = [NSURL fileURLWithPath:@"/usr/bin/python3"];
    task.arguments = @[@"-I",@"-B",helper,self.project.path];
    task.currentDirectoryURL = [NSURL fileURLWithPath:NSTemporaryDirectory() isDirectory:YES];
    NSPipe *input = [NSPipe pipe], *output = [NSPipe pipe];
    task.standardInput = input;
    task.standardOutput = output;
    task.standardError = [NSFileHandle fileHandleWithNullDevice];
    NSError *error = nil;
    if (![task launchAndReturnError:&error]) {
        self.notice.stringValue = error.localizedDescription;
        return;
    }
    self.game = task;
    self.control = input.fileHandleForWriting;
    self.stop.enabled = YES;
    __weak HerdrWebPane *weakPane = self;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        // Helper emits a single short line, then lives until the pane closes its pipe.
        NSData *data = output.fileHandleForReading.availableData;
        NSString *line = [[[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding]
                          stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
        dispatch_async(dispatch_get_main_queue(), ^{
            HerdrWebPane *pane = weakPane;
            if (pane.game != task) return;
            if (![line hasPrefix:@"http://127.0.0.1:"] || !localPage([NSURL URLWithString:line])) {
                [pane stopGame:nil];
                pane.notice.stringValue = line.length ? line : @"Could not launch the game helper. Check Python 3.";
                pane.notice.toolTip = pane.notice.stringValue;
                return;
            }
            pane.address.stringValue = line;
            pane.restart.enabled = YES;
            [pane loadAddress:nil];
        });
    });
}
- (BOOL)performKeyEquivalent:(NSEvent *)event {
    if (self.window.isKeyWindow && !self.gamePane &&
        (event.modifierFlags & NSEventModifierFlagDeviceIndependentFlagsMask) == NSEventModifierFlagCommand) {
        if (self.generic && [event.charactersIgnoringModifiers isEqual:@"l"]) {
            self.notice.hidden = self.address.hidden = NO;
            self.notice.stringValue = @"Enter a local HTTP or HTTPS address and press Return.";
            [self.window makeFirstResponder:self.address];
            [self.address selectText:nil];
            return YES;
        }
        if ([event.charactersIgnoringModifiers isEqual:@"r"] && self.origin) {
            [self.page reload];
            return YES;
        }
    }
    return [super performKeyEquivalent:event];
}
- (void)cancelOperation:(id)sender {
    if (self.generic && self.origin && !self.address.hidden) {
        self.notice.hidden = self.address.hidden = YES;
        [self.window makeFirstResponder:self.page];
    } else [super cancelOperation:sender];
}
- (void)reload:(id)sender { [self loadAddress:sender]; }
- (void)loadAddress:(id)sender {
    NSString *s = [self.address.stringValue stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (![s containsString:@"://"]) s = [@"http://" stringByAppendingString:s];
    NSURL *url = [NSURL URLWithString:s];
    if (!localPage(url)) {
        self.notice.stringValue = @"Use localhost or a loopback IP with no credentials.";
        return;
    }
    self.fps.stringValue = @"— FPS";
    if (self.generic) {
        self.address.hidden = YES;
        [self.window makeFirstResponder:self.page];
    }
    self.origin = pageOrigin(url);
    self.notice.stringValue = @"Loading…";
    [self.page loadRequest:[NSURLRequest requestWithURL:url cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:15]];
}
- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)a
    decisionHandler:(void (^)(WKNavigationActionPolicy))reply {
    NSURL *url = a.request.URL;
    if (self.gamePane && !self.origin && [url.absoluteString isEqual:@"about:blank"]) {
        reply(WKNavigationActionPolicyAllow);
        return;
    }
    if (self.studio && a.shouldPerformDownload && a.sourceFrame.isMainFrame &&
        [url.absoluteString hasPrefix:@"blob:http://127.0.0.1:5186/"]) {
        reply(WKNavigationActionPolicyDownload);
        return;
    }
    if (self.studio && ![url.path hasPrefix:@"/studio/"]) {
        reply(WKNavigationActionPolicyCancel);
        return;
    }
    BOOL allow = a.targetFrame && !a.shouldPerformDownload && localPage(url) && [self.origin isEqual:pageOrigin(url)];
    if (!allow && self.gamePane) self.notice.stringValue = @"Navigation blocked.";
    reply(allow ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}
- (void)webView:(WKWebView *)view decidePolicyForNavigationResponse:(WKNavigationResponse *)r
    decisionHandler:(void (^)(WKNavigationResponsePolicy))reply {
    NSURL *url = r.response.URL;
    if (self.gamePane && !self.origin && [url.absoluteString isEqual:@"about:blank"]) {
        reply(WKNavigationResponsePolicyAllow);
        return;
    }
    BOOL allow = r.canShowMIMEType && localPage(url) && [self.origin isEqual:pageOrigin(url)];
    reply(allow ? WKNavigationResponsePolicyAllow : WKNavigationResponsePolicyCancel);
}
- (void)webView:(WKWebView *)webView navigationAction:(WKNavigationAction *)action didBecomeDownload:(WKDownload *)download {
    if (self.studio) download.delegate = self;
}
- (void)download:(WKDownload *)download decideDestinationUsingResponse:(NSURLResponse *)response
    suggestedFilename:(NSString *)name completionHandler:(void (^)(NSURL *))reply {
    if (!self.studio || !self.window || ![@[@"png", @"wav", @"txt", @"json"] containsObject:name.pathExtension.lowercaseString]) {
        reply(nil);
        return;
    }
    NSSavePanel *save = NSSavePanel.savePanel;
    save.nameFieldStringValue = name.lastPathComponent;
    if ([name.pathExtension.lowercaseString isEqual:@"wav"])
        save.directoryURL = [NSURL fileURLWithPath:[NSHomeDirectory() stringByAppendingPathComponent:@"projects/scratchpad/voice-and-audio-outputs"] isDirectory:YES];
    [save beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse result) {
        reply(result == NSModalResponseOK ? save.URL : nil);
    }];
}
- (void)webView:(WKWebView *)view runOpenPanelWithParameters:(WKOpenPanelParameters *)params
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> *))reply {
    if (!self.studio || !frame.isMainFrame || !self.window) { reply(nil); return; }
    NSOpenPanel *picker = NSOpenPanel.openPanel;
    picker.canChooseDirectories = NO;
    picker.allowsMultipleSelection = params.allowsMultipleSelection;
    [picker beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse result) {
        reply(result == NSModalResponseOK ? picker.URLs : nil);
    }];
}
- (void)webView:(WKWebView *)view runJavaScriptConfirmPanelWithMessage:(NSString *)message
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(BOOL))reply {
    if (!self.studio || !frame.isMainFrame || !self.window) { reply(NO); return; }
    NSAlert *alert = [NSAlert new];
    alert.messageText = @"Herdr Studio";
    alert.informativeText = message;
    [alert addButtonWithTitle:@"Continue"];
    [alert addButtonWithTitle:@"Cancel"];
    [alert beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse result) {
        reply(result == NSAlertFirstButtonReturn);
    }];
}
- (void)webView:(WKWebView *)view requestMediaCapturePermissionForOrigin:(WKSecurityOrigin *)origin
    initiatedByFrame:(WKFrameInfo *)frame type:(WKMediaCaptureType)type decisionHandler:(void (^)(WKPermissionDecision))reply {
    reply(WKPermissionDecisionDeny);
}
- (void)webView:(WKWebView *)view didFinishNavigation:(WKNavigation *)navigation {
    if (self.gamePane) {
        if (!self.origin || ![pageOrigin(view.URL) isEqual:self.origin]) return;
        self.notice.stringValue = view.title ?: self.project.URLByDeletingLastPathComponent.lastPathComponent;
        if (self.superview) [self.window makeFirstResponder:view];
        return;
    }
    self.notice.hidden = YES;
    self.address.stringValue = view.URL.absoluteString ?: @"";
    self.notice.stringValue = view.title ?: @"Local preview";
}
- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if (error.code != NSURLErrorCancelled) {
        self.notice.hidden = NO;
        if (self.generic) self.address.hidden = NO;
        self.notice.stringValue = error.localizedDescription;
    }
}
- (void)webView:(WKWebView *)view didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    [self webView:view didFailProvisionalNavigation:navigation withError:error];
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view {
    self.notice.hidden = NO;
    self.notice.stringValue = self.gamePane ? @"Game stopped. Click Restart to try again." : @"Page stopped. Press ⌘R to retry.";
}
- (BOOL)acceptsLibraryDrag {
    return self.company && self.window.isKeyWindow && !self.page.loading &&
        [self.page.URL.absoluteString isEqual:clayPage(CompanyPane)];
}
- (void)sendDrag:(NSString *)phase point:(NSPoint)point {
    if (![self.page.URL.absoluteString isEqual:clayPage(CompanyPane)]) return;
    NSDictionary *detail = @{@"phase":phase, @"template":self.dragTemplate,
                             @"x":@(point.x), @"y":@(point.y)};
    [self.page callAsyncJavaScript:
        @"if(location.href===company) window.dispatchEvent(new CustomEvent('clay-library-drag',{detail}))"
        arguments:@{@"detail":detail, @"company":clayPage(CompanyPane)}
        inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:nil];
}
- (void)endLibraryDrag {
    if (!self.dragMonitor) return;
    if (self.dragInside) [self sendDrag:@"cancel" point:NSZeroPoint];
    self.dragInside = NO;
    [NSEvent removeMonitor:self.dragMonitor];
    self.dragMonitor = nil;
    [NSNotificationCenter.defaultCenter removeObserver:self name:NSWindowDidResignKeyNotification object:nil];
    [self.dragBadge removeFromSuperview];
    self.dragBadge = nil;
    self.dragTemplate = nil;
}
- (void)cancelLibraryDrag:(NSNotification *)note { [self endLibraryDrag]; }
- (void)trackLibraryDrag:(NSEvent *)event start:(NSPoint)start {
    if (event.window != self.window || !self.acceptsLibraryDrag ||
        event.type == NSEventTypeLeftMouseDown || event.type == NSEventTypeKeyDown) {
        [self endLibraryDrag];
        return;
    }
    NSPoint p = event.locationInWindow;
    BOOL up = event.type == NSEventTypeLeftMouseUp;
    if (!self.dragBadge) {
        if (up) { [self endLibraryDrag]; return; }
        if (hypot(p.x-start.x, p.y-start.y) < 4) return;
        NSString *name = [[self.dragTemplate stringByReplacingOccurrencesOfString:@"-" withString:@" "] capitalizedString];
        self.dragBadge = [NSTextField labelWithString:[NSString stringWithFormat:@"  +  %@  ",name]];
        self.dragBadge.font = [NSFont systemFontOfSize:13 weight:NSFontWeightSemibold];
        self.dragBadge.backgroundColor = NSColor.controlAccentColor;
        self.dragBadge.drawsBackground = YES;
        self.dragBadge.textColor = NSColor.whiteColor;
        [self.dragBadge sizeToFit];
        [self.superview addSubview:self.dragBadge];
    }
    NSPoint pos = [self.superview convertPoint:p fromView:nil];
    [self.dragBadge setFrameOrigin:NSMakePoint(pos.x+12, pos.y+(self.superview.isFlipped ? 12 : -30))];
    NSPoint unit;
    if (viewportPoint(self.page.bounds, self.page.isFlipped, [self.page convertPoint:p fromView:nil], &unit)) {
        [self sendDrag:up ? @"drop" : @"move" point:unit];
        self.dragInside = !up;
    } else if (self.dragInside) {
        [self sendDrag:@"cancel" point:NSZeroPoint];
        self.dragInside = NO;
    }
    if (up) [self endLibraryDrag];
}
- (void)beginLibraryDrag:(NSString *)identifier start:(NSPoint)start {
    [self endLibraryDrag];
    self.dragTemplate = identifier;
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(cancelLibraryDrag:)
        name:NSWindowDidResignKeyNotification object:self.window];
    __weak HerdrWebPane *weakPane = self;
    self.dragMonitor = [NSEvent addLocalMonitorForEventsMatchingMask:
        NSEventMaskLeftMouseDragged | NSEventMaskLeftMouseUp | NSEventMaskLeftMouseDown | NSEventMaskKeyDown
        handler:^NSEvent *(NSEvent *event) {
            [weakPane trackLibraryDrag:event start:start];
            return event; // GPUI still owns the original click and release.
        }];
}
- (void)detach {
    [self endLibraryDrag];
    if (!self.superview) return;
    NSResponder *first = self.window.firstResponder;
    if (([first isKindOfClass:NSView.class] && [(NSView *)first isDescendantOf:self]) ||
        (first && first == self.address.currentEditor)) [self.window makeFirstResponder:self.superview];
    [self removeFromSuperview];
    [self.page pauseAllMediaPlaybackWithCompletionHandler:nil];
}
@end

// The GPUI window owns these views. Each tab retains its own browsing history.
static char panesKey;
void herdr_library_drag(const char *templateID) {
    if (!NSThread.isMainThread || !templateID || !(NSEvent.pressedMouseButtons & 1)) return;
    NSString *identifier = @(templateID);
    if (!libraryID(identifier)) return;
    NSEvent *event = NSApp.currentEvent;
    if (event.type != NSEventTypeLeftMouseDown || event.window != NSApp.keyWindow) return;
    // Walk from the pressed GPUI view to its window root, never across windows or detached tabs.
    NSView *root = event.window.contentView;
    NSPoint point = [root.superview convertPoint:event.locationInWindow fromView:nil];
    for (NSView *v = [root hitTest:point]; v; v = v.superview) {
        NSDictionary *panes = objc_getAssociatedObject(v, &panesKey);
        for (HerdrWebPane *pane in panes.allValues) {
            if (pane.superview == v && pane.acceptsLibraryDrag) {
                [pane beginLibraryDrag:identifier start:event.locationInWindow];
                return;
            }
        }
    }
}
void herdr_web_sync(void *parent, const char *current, const char *const *ids, size_t count) {
    NSView *root = (__bridge NSView *)parent;
    NSMutableDictionary *panes = objc_getAssociatedObject(root,&panesKey);
    if (!panes.count) return;
    NSString *shown = current ? @(current) : nil;
    for (NSString *key in panes.allKeys) {
        if ([key isEqual:shown]) continue;
        HerdrWebPane *pane = panes[key];
        [pane detach];
        BOOL found = NO;
        for (size_t i = 0; i < count; i++) if (!strcmp(key.UTF8String,ids[i])) { found = YES; break; }
        if (!found) {
            if (pane.gamePane) [pane stopGame:nil];
            [pane.page stopLoading];
            [panes removeObjectForKey:key];
        }
    }
}

void herdr_web_place(void *parent, const char *identifier, double x, double y, double w, double h, unsigned char kind) {
    NSView *root = (__bridge NSView *)parent;
    NSMutableDictionary *panes = objc_getAssociatedObject(root,&panesKey);
    if (!panes) {
        panes = [NSMutableDictionary dictionary];
        objc_setAssociatedObject(root,&panesKey,panes,OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    }
    NSString *key = @(identifier);
    NSRect frame = NSMakeRect(x, root.isFlipped ? y : NSHeight(root.bounds)-y-h, w,h);
    frame = NSIntersectionRect(frame,root.bounds);
    if (frame.size.width < 350 || frame.size.height < 100) { [panes[key] detach]; return; }
    HerdrWebPane *pane = panes[key];
    if (!pane) panes[key] = pane = [[HerdrWebPane alloc] initWithFrame:frame kind:kind];
    if (!NSEqualRects(pane.frame,frame)) pane.frame = frame;
    if (!pane.superview) [root addSubview:pane];
}
